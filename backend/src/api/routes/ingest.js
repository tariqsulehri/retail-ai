// ============================================================
// POST /api/ingest/upload
// Accepts PDF or CSV file upload
// Runs the correct adapter → normalizer → DB writer pipeline
// Returns ingestion summary with inserted/skipped/failed counts
// ============================================================

const express  = require('express');
const multer   = require('multer');
const path     = require('path');
const fs       = require('fs');
const crypto   = require('crypto');
const { PrismaClient } = require('@prisma/client');

const { PDFAdapter }       = require('../../ingestion/adapters/pdfAdapter');
const { IngestionWriter }  = require('../../ingestion/normalizer/ingestionWriter');
const { embedDocument }    = require('../../rag/embeddingService');
const { clearAll }         = require('../../utils/cacheHelper');

const router = express.Router();
const prisma = new PrismaClient();

// Multer — store uploads in /tmp, limit 50MB
const upload = multer({
  dest: '/tmp/disp-sale-uploads/',
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (['.pdf', '.csv'].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF and CSV files are accepted'));
    }
  },
});

// ----------------------------------------------------------
// POST /api/ingest/upload
// Body (multipart/form-data):
//   file        — PDF or CSV file
//   period_date — YYYY-MM-DD (the reporting date)
//   source_id   — ID from data_sources table (optional, defaults to PDF source)
// ----------------------------------------------------------
router.post('/upload', upload.single('file'), async (req, res) => {
  const startedAt = new Date();

  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }

  const filePath   = req.file.path;
  const filename   = req.file.originalname;
  const ext        = path.extname(filename).toLowerCase();
  const periodDate = req.body.period_date
    ? new Date(req.body.period_date)
    : new Date(); // default to today

  // Validate period_date
  if (isNaN(periodDate.getTime())) {
    fs.unlinkSync(filePath);
    return res.status(400).json({ error: 'Invalid period_date. Use YYYY-MM-DD format.' });
  }

  // Resolve source_id — find PDF source or use provided
  let sourceId = parseInt(req.body.source_id, 10) || null;
  if (!sourceId) {
    const pdfSource = await prisma.dataSource.findFirst({
      where: { sourceType: 'pdf' },
    });
    sourceId = pdfSource?.id;
    if (!sourceId) {
      fs.unlinkSync(filePath);
      return res.status(500).json({ error: 'No PDF data source registered. Run seed first.' });
    }
  }

  // Create ingestion log entry
  const log = await prisma.ingestionLog.create({
    data: {
      sourceId,
      triggeredBy: 'manual',
      startedAt,
      status: 'running',
    },
  });

  try {
    // ----------------------------------------------------------
    // 1. Check for duplicate file (same SHA-256 hash)
    // ----------------------------------------------------------
    const buffer   = fs.readFileSync(filePath);
    const fileHash = crypto.createHash('sha256').update(buffer).digest('hex');

    const existingDoc = await prisma.reportDocument.findUnique({
      where: { fileHash },
    });

    if (existingDoc) {
      fs.unlinkSync(filePath);
      await _finalizeLog(log.id, 'skipped', 0, 0, existingDoc.rowsInserted, 0);
      return res.status(200).json({
        message:  'File already processed — no duplicates inserted',
        fileHash,
        document: existingDoc,
      });
    }

    // ----------------------------------------------------------
    // 2. Register the document
    // ----------------------------------------------------------
    const document = await prisma.reportDocument.create({
      data: { filename, fileHash, periodDate, sourceId },
    });

    // ----------------------------------------------------------
    // 3. Run the appropriate adapter
    // ----------------------------------------------------------
    let rows = [];

    if (ext === '.pdf') {
      const adapter = new PDFAdapter({ filePath, periodDate, sourceId });
      await adapter.connect();
      rows = await adapter.fetchRows();
      await adapter.disconnect();

    } else if (ext === '.csv') {
      // CSV adapter — same interface, import when built
      // const { CSVAdapter } = require('../ingestion/adapters/csvAdapter');
      // const adapter = new CSVAdapter({ filePath, periodDate, sourceId });
      // rows = await adapter.fetchRows();
      throw new Error('CSV adapter coming in next iteration');
    }

    // ----------------------------------------------------------
    // 4. Write rows with deduplication
    // ----------------------------------------------------------
    const writer  = new IngestionWriter({ sourceId, triggeredBy: 'manual', logId: log.id });
    const summary = await writer.writeRows(rows, { documentId: document.id });

    // ----------------------------------------------------------
    // 5. Update document stats + finalize log
    // ----------------------------------------------------------
    await prisma.reportDocument.update({
      where:  { id: document.id },
      data:   { rowsTotal: rows.length, rowsInserted: summary.inserted, rowsSkipped: summary.skipped },
    });

    const finishedAt = new Date();
    await _finalizeLog(
      log.id, 'success', finishedAt - startedAt,
      rows.length, summary.inserted, summary.skipped, summary.failed
    );

    // Clean up temp file
    fs.unlinkSync(filePath);

    // ----------------------------------------------------------
    // 6. Trigger RAG embedding pipeline (Phase 5)
    //    Fire-and-forget — don't block the upload response.
    //    If Ollama is offline, embedding will be retried via
    //    POST /api/rag/embed/all when it comes back online.
    // ----------------------------------------------------------
    if (summary.inserted > 0) {
      // Clear analytics cache so dashboard shows fresh data immediately
      await clearAll()

      embedDocument(document.id).catch(err => {
        console.warn(`[IngestRoute] Auto-embedding failed for doc ${document.id}:`, err.message)
      })
    }

    return res.status(200).json({
      message:    'Ingestion complete',
      document:   { id: document.id, filename },
      period:     periodDate.toISOString().split('T')[0],
      summary: {
        total:    rows.length,
        inserted: summary.inserted,
        skipped:  summary.skipped,   // duplicates from previous imports
        failed:   summary.failed,
      },
      durationMs: finishedAt - startedAt,
    });

  } catch (err) {
    fs.existsSync(filePath) && fs.unlinkSync(filePath);
    await _finalizeLog(log.id, 'failed', 0, 0, 0, 0, err.message);
    console.error('Ingestion error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// ----------------------------------------------------------
// GET /api/ingest/logs — ingestion history
// ----------------------------------------------------------
router.get('/logs', async (req, res) => {
  const { source_id, limit = 20, offset = 0 } = req.query;
  const where = source_id ? { sourceId: parseInt(source_id, 10) } : {};

  const logs = await prisma.ingestionLog.findMany({
    where,
    orderBy: { startedAt: 'desc' },
    take:    parseInt(limit, 10),
    skip:    parseInt(offset, 10),
    include: { source: { select: { name: true, sourceType: true } } },
  });

  const total = await prisma.ingestionLog.count({ where });

  return res.json({ logs, total, limit, offset });
});

// ----------------------------------------------------------
// GET /api/ingest/sources — list registered data sources
// ----------------------------------------------------------
router.get('/sources', async (req, res) => {
  const sources = await prisma.dataSource.findMany({
    orderBy: { createdAt: 'asc' },
    select: {
      id: true, name: true, sourceType: true,
      syncSchedule: true, lastSyncedAt: true, status: true,
    },
  });
  return res.json({ sources });
});

// ----------------------------------------------------------
// Helper — update ingestion log on completion
// ----------------------------------------------------------
async function _finalizeLog(logId, status, durationMs, processed, inserted, skipped, failed = 0, errorMessage = null) {
  await prisma.ingestionLog.update({
    where: { id: logId },
    data: {
      status, durationMs, finishedAt: new Date(),
      rowsProcessed: processed,
      rowsInserted:  inserted,
      rowsSkipped:   skipped,
      rowsFailed:    failed,
      errorMessage,
    },
  });
}

module.exports = router;
