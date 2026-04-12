// ============================================================
// PDF Adapter — Disp Sale Report Parser
//
// Column order (from PDF header):
// Bid | Tid | TYPE | SWEETS | BISCUITS | BREAD | RUSK | PIZZA | CROSS
//      | KITCHEN | DG | FC | DC | NIMKO | IC_CREAM | MILK | BVIT
//      | FEROZEN | HTOTAL | GHEE | CSD | WH | TOTAL
//
// Each BID group has 5 rows (TID 1-5):
//   1 = Dispatch
//   2 = Return      (negative values)
//   3 = T-Dispatch  (Dispatch + Return)
//   4 = Sale
//   5 = Diff        (Sale - T-Dispatch)
//
// NOTE: pdf-parse concatenates all column values without spaces
// because the PDF uses positioned text (no actual space characters).
// We use a custom pagerender with pdfjs-dist coordinates to
// reconstruct proper column spacing before parsing.
// ============================================================

const pdfParse = require('pdf-parse');
const fs       = require('fs');
const path     = require('path');
const crypto   = require('crypto');

// Column names after TYPE in exact PDF order
const VALUE_COLS = [
  'sweets', 'biscuits', 'bread', 'rusk', 'pizza', 'cross',
  'kitchen', 'dg', 'fc', 'dc', 'nimko', 'ic_cream', 'milk',
  'bvit', 'ferozen', 'htotal', 'ghee', 'csd', 'wh', 'total',
];

const TYPE_MAP = { 1: 'Dispatch', 2: 'Return', 3: 'T-Dispatch', 4: 'Sale', 5: 'Diff' };

// Valid type keywords in PDF
const TYPE_KEYWORDS = ['Dispatch', 'Return', 'T-Dispatch', 'Sale', 'Diff'];

// ============================================================
// RowDTO — common contract shared with ingestionWriter
// ============================================================
class RowDTO {
  constructor({ bid, periodDate, typeId, typeName, items, htotal, total, sourceId }) {
    this.bid        = parseInt(bid, 10);
    this.periodDate = periodDate;
    this.typeId     = parseInt(typeId, 10);
    this.typeName   = typeName;
    this.sourceId   = sourceId;

    this.sweets   = parseNum(items.sweets);
    this.biscuits = parseNum(items.biscuits);
    this.bread    = parseNum(items.bread);
    this.rusk     = parseNum(items.rusk);
    this.pizza    = parseNum(items.pizza);
    this.cross    = parseNum(items.cross);
    this.kitchen  = parseNum(items.kitchen);
    this.dg       = parseNum(items.dg);
    this.fc       = parseNum(items.fc);
    this.dc       = parseNum(items.dc);
    this.nimko    = parseNum(items.nimko);
    this.icCream  = parseNum(items.ic_cream);
    this.milk     = parseNum(items.milk);
    this.bvit     = parseNum(items.bvit);
    this.ferozen  = parseNum(items.ferozen);
    this.ghee     = parseNum(items.ghee);
    this.csd      = parseNum(items.csd);
    this.wh       = parseNum(items.wh);
    this.htotal   = parseNum(htotal);
    this.total    = parseNum(total);

    this.hash = crypto
      .createHash('sha256')
      .update(`${this.bid}|${this.periodDate.toISOString().split('T')[0]}|${this.typeId}`)
      .digest('hex');
  }
}

function parseNum(val) {
  if (val === null || val === undefined || val === '') return 0;
  const n = parseFloat(String(val).replace(/,/g, ''));
  return isNaN(n) ? 0 : n;
}

// ============================================================
// Custom pdfjs-dist page renderer
//
// pdf-parse concatenates text items without regard to their
// X-position, producing lines like:
//   "2211Dispatch20470200000096507200775000044502079700336020797"
//
// This renderer groups text items by their Y coordinate (row),
// sorts each row by X, and joins items with spaces so the
// line becomes:
//   "221 1 Dispatch 2047 0 200 0 0 ..."
// ============================================================
async function renderPageWithPositions(pageData) {
  const textContent = await pageData.getTextContent();
  if (!textContent.items || textContent.items.length === 0) return '';

  const ROW_TOLERANCE = 3; // Y pixels within which items belong to the same row

  // Bucket text items by row
  const rows = [];
  for (const item of textContent.items) {
    const str = item.str;
    if (!str || str.trim() === '') continue;

    const x = item.transform[4];
    const y = Math.round(item.transform[5]);

    let row = rows.find(r => Math.abs(r.y - y) <= ROW_TOLERANCE);
    if (!row) {
      row = { y, items: [] };
      rows.push(row);
    }
    row.items.push({ x, str });
  }

  // Sort rows top-to-bottom (PDF Y axis is bottom-up, so sort descending)
  rows.sort((a, b) => b.y - a.y);

  // Within each row sort left-to-right and join with a single space
  return rows
    .map(row => {
      row.items.sort((a, b) => a.x - b.x);
      return row.items.map(i => i.str).join(' ');
    })
    .filter(l => l.trim())
    .join('\n');
}

// ============================================================
// ADAPTER CLASS
// ============================================================
class PDFAdapter {
  constructor({ filePath, periodDate, sourceId }) {
    this.filePath   = filePath;
    this.periodDate = periodDate instanceof Date ? periodDate : new Date(periodDate);
    this.sourceId   = sourceId;
    this.fileHash   = null;
    this.filename   = path.basename(filePath);
  }

  async connect() {
    const buffer    = fs.readFileSync(this.filePath);
    this.fileHash   = crypto.createHash('sha256').update(buffer).digest('hex');
    this._rawBuffer = buffer;
    return { fileHash: this.fileHash, filename: this.filename };
  }

  async fetchRows() {
    if (!this._rawBuffer) throw new Error('Call connect() before fetchRows()');

    const data  = await pdfParse(this._rawBuffer, { pagerender: renderPageWithPositions });
    const lines = data.text
      .split('\n')
      .map(l => l.trim())
      .filter(l => l.length > 0);

    console.log(`\n📄 PDF extracted ${lines.length} lines (with coordinate spacing)`);
    console.log('   First 5 data lines:');
    lines.filter(l => /^\d/.test(l)).slice(0, 5).forEach(l => console.log(`   → ${l}`));

    const rawRows = this._parseLines(lines);
    return this._toRowDTOs(rawRows);
  }

  async disconnect() {}

  // ----------------------------------------------------------
  // _parseLines
  // After coordinate-based extraction each line looks like:
  //   "221 1 Dispatch 2047 0 200 0 0 0 0 965 0 ..."
  // ----------------------------------------------------------
  _parseLines(lines) {
    const rows    = [];
    const skipped = { header: 0, noBid: 0, noTid: 0, incomplete: 0 };

    for (const line of lines) {
      // Normalise parenthesised negatives: (500) → -500
      const normalised = line.replace(/\((\d[\d,.]*)\)/g, '-$1');

      // Tokenise on whitespace
      const tokens = normalised.split(/\s+/).filter(Boolean);
      if (tokens.length < 5) continue;

      // ── BID — first numeric token (3-digit branch code) ──
      const bid = parseInt(tokens[0], 10);
      if (isNaN(bid) || bid <= 0) { skipped.noBid++; continue; }

      // ── TID — second token, 1-5 ──
      const tid = parseInt(tokens[1], 10);
      if (![1, 2, 3, 4, 5].includes(tid)) { skipped.noTid++; continue; }

      // ── TYPE — find type keyword starting from token[2] ──
      // Handles "Dispatch", "Return", "Sale", "Diff", "T-Dispatch" or "T Dispatch"
      let typeText  = null;
      let valueStart = 3;

      const t2 = tokens[2];
      if (t2 === 'T-Dispatch' || t2 === 'T') {
        typeText   = 'T-Dispatch';
        valueStart = t2 === 'T' && tokens[3] === 'Dispatch' ? 4 : 3;
      } else if (TYPE_KEYWORDS.includes(t2)) {
        typeText   = t2;
        valueStart = 3;
      } else {
        // Skip header row or unrecognised line
        skipped.header++;
        continue;
      }

      // ── Values — must have exactly VALUE_COLS.length numeric tokens ──
      const valueTokens = tokens.slice(valueStart);
      if (valueTokens.length < VALUE_COLS.length) {
        skipped.incomplete++;
        continue;
      }

      const items = {};
      VALUE_COLS.forEach((col, i) => { items[col] = parseNum(valueTokens[i]); });

      rows.push({ bid, tid, typeText, items, htotal: items.htotal, total: items.total });
    }

    console.log(`\n📊 Parsed ${rows.length} rows`);
    console.log(`   Skipped — header/unknown: ${skipped.header}, no BID: ${skipped.noBid}, bad TID: ${skipped.noTid}, incomplete: ${skipped.incomplete}\n`);

    return rows;
  }

  _toRowDTOs(rawRows) {
    return rawRows.map(row => new RowDTO({
      bid:        row.bid,
      periodDate: this.periodDate,
      typeId:     row.tid,
      typeName:   TYPE_MAP[row.tid] || row.typeText,
      items:      row.items,
      htotal:     row.htotal,
      total:      row.total,
      sourceId:   this.sourceId,
    }));
  }
}

module.exports = { PDFAdapter, RowDTO, parseNum, TYPE_MAP };
