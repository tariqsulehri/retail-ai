/**
 * @fileoverview Embedding Service — Phase 5 RAG Engine
 *
 * Converts dispatch/sale report data into multilingual text chunks,
 * generates vector embeddings via Ollama (nomic-embed-text), and stores
 * them in PostgreSQL pgvector for semantic similarity search.
 *
 * Architecture overview:
 *
 *   DispatchTransaction rows
 *         │
 *         ▼
 *   chunkBranchRows()       ← converts each branch/period/type row into
 *         │                    a human-readable text passage (in English + locale)
 *         ▼
 *   embedText()             ← sends text to Ollama /api/embeddings
 *         │                    returns 768-dim float vector
 *         ▼
 *   storeEmbedding()        ← UPSERT into DocumentEmbedding (pgvector)
 *
 * Embedding model: nomic-embed-text (768 dims, multilingual-capable)
 * Similarity metric: cosine distance (<=> operator in pgvector)
 *
 * Why not store raw SQL rows?
 *   Semantic search needs natural language — vectors of "dispatched 120 sweets
 *   to branch 221" are semantically queryable; raw numbers are not.
 *
 * Usage:
 *   const { embedDocument } = require('./embeddingService')
 *   await embedDocument(documentId, rows, locale)
 */

const { PrismaClient } = require('@prisma/client')
const axios            = require('axios')
const OpenAI           = require('openai')

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })

// Shared Prisma instance — use the module-level singleton pattern
const prisma = new PrismaClient()

// ---------------------------------------------------------------------------
// Configuration constants
// ---------------------------------------------------------------------------

/**
 * Ollama API base URL — falls back to localhost if not configured.
 * In Docker Compose this is typically http://ollama:11434
 */
const OPENAI_EMBED_MODEL = process.env.OPENAI_EMBED_MODEL || 'text-embedding-3-small'

/**
 * Maximum number of embeddings to write to DB in a single transaction.
 * Prevents memory spikes when processing large reports.
 */
const EMBED_BATCH_SIZE = 20

/**
 * The 18 item column codes — must match the order in DispatchTransaction.
 * Used to build human-readable text from raw numeric row data.
 */
const ITEM_CODES = [
  'sweets', 'biscuits', 'bread', 'rusk', 'pizza', 'cross',
  'kitchen', 'dg', 'fc', 'dc', 'nimko', 'icCream',
  'milk', 'bvit', 'ferozen', 'ghee', 'csd', 'wh',
]

/**
 * Human-readable names for each item code (English only — embeddings use EN).
 * Arabic/Urdu/French labels are stored in ItemMaster and used for UI only.
 */
const ITEM_LABELS = {
  sweets:   'Sweets',
  biscuits: 'Biscuits',
  bread:    'Bread',
  rusk:     'Rusk',
  pizza:    'Pizza',
  cross:    'Cross',
  kitchen:  'Kitchen',
  dg:       'DG',
  fc:       'FC',
  dc:       'DC',
  nimko:    'Nimko',
  icCream:  'Ice Cream',
  milk:     'Milk',
  bvit:     'BVIT',
  ferozen:  'Ferozen',
  ghee:     'Ghee',
  csd:      'CSD',
  wh:       'WH',
}

/**
 * Maps type_id (1–5) to its report row name.
 * Used to make the text passage human-readable and queryable.
 */
const TYPE_NAMES = {
  1: 'Dispatch',
  2: 'Return',
  3: 'T-Dispatch (Net Dispatched)',
  4: 'Sale',
  5: 'Diff (Surplus/Loss)',
}

// ---------------------------------------------------------------------------
// Text chunk generation
// ---------------------------------------------------------------------------

/**
 * Converts a single DispatchTransaction row into a descriptive English
 * text passage suitable for embedding and semantic search.
 *
 * Why English for embeddings?
 *   nomic-embed-text's multilingual support is stronger in English.
 *   The LLM response is translated, but the retrieval vector space is English.
 *   Cross-lingual queries (Arabic query → English chunk) still work because
 *   semantic concepts align across languages in the embedding space.
 *
 * Example output:
 *   "Branch 221 (Area: North, City: Karachi) on 2024-01-15 (daily period):
 *    Sale row — Sweets: 120, Biscuits: 85, Bread: 200, ..., Total: 1450.
 *    Dispatch was 1500; Diff (surplus/loss) is -50 (loss)."
 *
 * @param {object} row      - DispatchTransaction with included Branch/Period relations
 * @param {string} typeName - Human-readable type label (from TYPE_NAMES)
 * @returns {string} Natural language text chunk for this row
 */
function rowToText(row, typeName) {
  // Build branch context string — include hierarchy for richer semantic matching
  const branchLabel = row.branch
    ? `Branch ${row.bid} (Area: ${row.branch.area?.name || 'Unknown'}, City: ${row.branch.area?.city?.name || 'Unknown'})`
    : `Branch ${row.bid}`

  // Build the date/period context
  const period      = row.period || {}
  const dateLabel   = period.periodDate
    ? new Date(period.periodDate).toISOString().split('T')[0]
    : 'unknown date'
  const periodType  = period.periodType || 'daily'

  // Build item-by-item breakdown string (only non-zero values to keep text compact)
  const itemParts = ITEM_CODES
    .map(code => {
      const val = row[code]
      // Skip zero/null items to keep the passage concise and informative
      return (val && val !== 0) ? `${ITEM_LABELS[code]}: ${val}` : null
    })
    .filter(Boolean)

  const itemSummary = itemParts.length > 0
    ? itemParts.join(', ')
    : 'all items zero'

  // Compose the full natural language chunk
  return [
    `${branchLabel} on ${dateLabel} (${periodType} period):`,
    `${typeName} row — ${itemSummary}.`,
    `Row total: ${row.total ?? 'N/A'}.`,
  ].join(' ')
}

/**
 * Generates an array of text chunks from all dispatch transaction rows
 * for a given document. Each row becomes one chunk.
 *
 * The chunk also carries metadata (bid, typeId, periodId) so that after
 * retrieval we can JOIN back to live DB data for exact numbers.
 *
 * @param {Array<object>} rows - DispatchTransaction rows (with branch/period includes)
 * @returns {Array<{ text: string, metadata: object }>} Chunks ready for embedding
 */
function chunkBranchRows(rows) {
  return rows.map(row => {
    const typeName = TYPE_NAMES[row.typeId] || `Type ${row.typeId}`
    const text     = rowToText(row, typeName)

    // Metadata is stored alongside the embedding so the retrieval step
    // can surface exact numbers without re-parsing the text chunk
    const metadata = {
      bid:      row.bid,
      typeId:   row.typeId,
      periodId: row.periodId,
      total:    row.total,
      typeName,
    }

    return { text, metadata }
  })
}

/**
 * Generates a summary-level chunk for the entire document.
 * This gives the RAG agent a high-level context it can surface for
 * broad questions like "how did we perform overall this month?"
 *
 * @param {object} docMeta - { documentId, fileName, totalBranches, dateRange }
 * @returns {{ text: string, metadata: object }}
 */
function chunkDocumentSummary(docMeta) {
  const text = [
    `Dispatch Sale Report: ${docMeta.fileName}.`,
    `Covers ${docMeta.totalBranches} branches.`,
    `Date range: ${docMeta.dateRange}.`,
    `This document contains dispatch, return, net dispatch, sale, and diff (surplus/loss) data`,
    `for all branches, broken down by 18 product categories.`,
  ].join(' ')

  return {
    text,
    metadata: { documentId: docMeta.documentId, type: 'document_summary' },
  }
}

// ---------------------------------------------------------------------------
// Ollama embedding API
// ---------------------------------------------------------------------------

/**
 * Sends a text string to the Ollama embedding endpoint and returns
 * the raw embedding vector (array of floats).
 *
 * Ollama API contract:
 *   POST http://localhost:11434/api/embeddings
 *   Body: { model: "nomic-embed-text", prompt: "<text>" }
 *   Response: { embedding: [float, float, ...] }  ← 768 dims for nomic-embed-text
 *
 * @param {string} text - The text to embed
 * @returns {Promise<number[]>} 768-dimensional embedding vector
 * @throws {Error} If Ollama is unreachable or returns an unexpected format
 */
async function embedText(text) {
  try {
    const response = await openai.embeddings.create({
      model:      OPENAI_EMBED_MODEL,
      input:      text,
      dimensions: 768,   // keep at 768 to match existing vector(768) DB column
    })

    const embedding = response.data?.[0]?.embedding
    if (!Array.isArray(embedding) || embedding.length === 0) {
      throw new Error(`Unexpected embedding response from OpenAI: ${JSON.stringify(response.data)}`)
    }

    return embedding
  } catch (err) {
    throw new Error(`Embedding failed for text "${text.slice(0, 60)}...": ${err.message}`)
  }
}

// ---------------------------------------------------------------------------
// pgvector storage
// ---------------------------------------------------------------------------

/**
 * Upserts a single embedding into the DocumentEmbedding table.
 *
 * Uses raw SQL UPSERT with pgvector's vector type to avoid double-storage.
 * The unique constraint is on (document_id, chunk_index) so re-ingesting
 * the same document just overwrites the existing vectors.
 *
 * Why raw SQL instead of Prisma?
 *   Prisma doesn't natively support pgvector's `vector` type casting.
 *   We use $executeRaw for the INSERT and Prisma for the conflict check.
 *
 * @param {number} documentId  - FK to ReportDocument.id
 * @param {number} chunkIndex  - 0-based position of this chunk in the document
 * @param {string} chunkText   - The original text that was embedded
 * @param {number[]} vector    - The embedding vector (768 floats)
 * @param {object} metadata    - Arbitrary JSON metadata (bid, typeId, etc.)
 * @returns {Promise<void>}
 */
async function storeEmbedding(documentId, chunkText, vector, bid, periodId, locale = 'en') {
  const vectorLiteral = `[${vector.join(',')}]`

  // Use raw SQL for pgvector's vector type cast
  // Table: document_embeddings (snake_case columns per Prisma @@map)
  await prisma.$executeRawUnsafe(`
    INSERT INTO document_embeddings
      (document_id, bid, period_id, locale, chunk_text, embedding, created_at)
    VALUES
      ($1, $2, $3, $4, $5, $6::vector, NOW())
  `, documentId, bid, periodId ?? null, locale, chunkText, vectorLiteral)
}

// ---------------------------------------------------------------------------
// Similarity search
// ---------------------------------------------------------------------------

/**
 * Performs a semantic similarity search against all stored embeddings.
 * Finds the `topK` most relevant chunks for the given query text.
 *
 * Steps:
 *   1. Embed the query text using the same model as at ingestion time
 *   2. Run cosine similarity search via pgvector (<=> operator)
 *   3. Filter by optional documentId to scope search to a single report
 *   4. Return chunk text + metadata for the LLM context window
 *
 * @param {string} queryText        - The user's question (any language)
 * @param {object} [opts={}]        - Search options
 * @param {number} [opts.topK=5]    - Number of results to return
 * @param {number} [opts.docId]     - Optional: restrict to a specific document
 * @returns {Promise<Array<{ chunkText: string, metadata: object, distance: number }>>}
 */
async function searchSimilar(queryText, { topK = 5, docId } = {}) {
  const queryVector   = await embedText(queryText)
  const vectorLiteral = `[${queryVector.join(',')}]`

  const docFilter = docId ? `AND document_id = ${parseInt(docId, 10)}` : ''

  const rows = await prisma.$queryRawUnsafe(`
    SELECT
      chunk_text,
      bid,
      period_id,
      embedding <=> '${vectorLiteral}'::vector AS distance
    FROM document_embeddings
    WHERE 1=1 ${docFilter}
    ORDER BY distance ASC
    LIMIT ${parseInt(topK, 10)}
  `)

  return rows.map(row => ({
    chunkText: row.chunk_text,
    metadata:  { bid: row.bid, periodId: row.period_id },
    distance:  Number(row.distance),
  }))
}

// ---------------------------------------------------------------------------
// Main entry point — embed an entire document
// ---------------------------------------------------------------------------

/**
 * Orchestrates the full embedding pipeline for a report document:
 *   1. Fetches all DispatchTransaction rows for the document
 *   2. Generates a document-level summary chunk
 *   3. Converts each row to a text chunk
 *   4. Embeds all chunks in batches (to avoid overwhelming Ollama)
 *   5. Stores all embeddings in pgvector
 *   6. Updates the ReportDocument.embedded flag
 *
 * This function is called automatically after successful ingestion
 * (from ingestRoutes) and can also be called manually for re-embedding.
 *
 * @param {number} documentId - The ReportDocument.id to embed
 * @param {string} [locale='en'] - Locale hint (currently unused in embedding,
 *                                 reserved for future multilingual chunking)
 * @returns {Promise<{ embedded: number, failed: number }>} Summary counts
 */
async function embedDocument(documentId, locale = 'en') {
  console.log(`[EmbeddingService] Starting embedding for document ${documentId}`)

  let embedded = 0
  let failed   = 0

  // ── Step 1: Get document metadata ───────────────────────────────────────
  const doc = await prisma.reportDocument.findUnique({
    where: { id: documentId },
  })

  if (!doc) {
    console.warn(`[EmbeddingService] Document ${documentId} not found`)
    return { embedded: 0, failed: 0 }
  }

  // ── Step 2: Fetch all transaction rows for this document ─────────────────
  // Match by sourceId + periodDate since there is no direct FK from
  // DispatchTransaction to ReportDocument.
  const transactions = await prisma.dispatchTransaction.findMany({
    where: {
      sourceId: doc.sourceId,
      period: {
        periodDate: doc.periodDate,
      },
    },
    include: {
      branch: {
        include: {
          area: {
            include: { city: true },
          },
        },
      },
      period: true,
    },
  })

  if (transactions.length === 0) {
    console.warn(`[EmbeddingService] No transactions found for document ${documentId}`)
    return { embedded: 0, failed: 0 }
  }

  // Determine date range from the fetched periods
  const dates = transactions
    .map(t => t.period?.periodDate)
    .filter(Boolean)
    .sort()
  const dateRange = dates.length > 0
    ? `${dates[0].toISOString().split('T')[0]} to ${dates[dates.length - 1].toISOString().split('T')[0]}`
    : 'unknown date range'

  const uniqueBranches = new Set(transactions.map(t => t.bid)).size

  // ── Step 3: Build all text chunks ────────────────────────────────────────
  // Start with one summary chunk for the whole document
  const summaryChunk = chunkDocumentSummary({
    documentId,
    fileName:      doc?.filename || `document_${documentId}`,
    totalBranches: uniqueBranches,
    dateRange,
  })

  // Convert each transaction row to a text chunk
  const rowChunks = chunkBranchRows(transactions)

  // All chunks in order: summary first, then row-level chunks
  const allChunks = [summaryChunk, ...rowChunks]

  console.log(`[EmbeddingService] Generated ${allChunks.length} chunks for document ${documentId}`)

  // ── Step 4 & 5: Embed and store in batches ───────────────────────────────
  for (let i = 0; i < allChunks.length; i += EMBED_BATCH_SIZE) {
    const batch = allChunks.slice(i, i + EMBED_BATCH_SIZE)

    for (let j = 0; j < batch.length; j++) {
      const chunk = batch[j]

      try {
        const vector = await embedText(chunk.text)

        await storeEmbedding(
          documentId,
          chunk.text,
          vector,
          chunk.metadata?.bid     ?? 0,
          chunk.metadata?.periodId ?? null,
        )

        embedded++
        if (embedded % 10 === 0) {
          console.log(`[EmbeddingService] Progress: ${embedded}/${allChunks.length} chunks embedded`)
        }
      } catch (err) {
        console.error(`[EmbeddingService] Failed chunk:`, err.message)
        failed++
      }
    }
  }

  console.log(`[EmbeddingService] Done — embedded: ${embedded}, failed: ${failed}`)
  return { embedded, failed }
}

/**
 * Re-embeds all documents that have not been embedded yet.
 * Useful for backfilling after upgrading the embedding model or
 * adding new documents programmatically.
 *
 * @returns {Promise<{ total: number, embedded: number, failed: number }>}
 */
async function embedAllPending() {
  // Find documents that have no embeddings yet
  const allDocs = await prisma.reportDocument.findMany({
    select: { id: true, filename: true },
  })
  const embeddedIds = await prisma.$queryRaw`
    SELECT DISTINCT document_id FROM document_embeddings
  `
  const embeddedSet = new Set(embeddedIds.map(r => Number(r.document_id)))
  const pending = allDocs.filter(d => !embeddedSet.has(d.id))

  console.log(`[EmbeddingService] ${pending.length} documents pending embedding`)

  let totalEmbedded = 0
  let totalFailed   = 0

  for (const doc of pending) {
    console.log(`[EmbeddingService] Embedding document: ${doc.filename} (id=${doc.id})`)
    const result = await embedDocument(doc.id)
    totalEmbedded += result.embedded
    totalFailed   += result.failed
  }

  return { total: pending.length, embedded: totalEmbedded, failed: totalFailed }
}

module.exports = {
  embedDocument,
  embedAllPending,
  searchSimilar,
  embedText,       // exported for testing
  chunkBranchRows, // exported for testing
  rowToText,       // exported for testing
}
