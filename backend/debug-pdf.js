/**
 * node debug-pdf.js /path/to/file.pdf
 */
const pdfParse = require('pdf-parse');
const fs       = require('fs');

async function renderPageWithPositions(pageData) {
  const textContent = await pageData.getTextContent();
  if (!textContent.items || textContent.items.length === 0) return '';
  const ROW_TOLERANCE = 3;
  const rows = [];
  for (const item of textContent.items) {
    const str = item.str;
    if (!str || str.trim() === '') continue;
    const x = item.transform[4];
    const y = Math.round(item.transform[5]);
    let row = rows.find(r => Math.abs(r.y - y) <= ROW_TOLERANCE);
    if (!row) { row = { y, items: [] }; rows.push(row); }
    row.items.push({ x, str });
  }
  rows.sort((a, b) => b.y - a.y);
  return rows
    .map(row => { row.items.sort((a, b) => a.x - b.x); return row.items.map(i => i.str).join(' '); })
    .filter(l => l.trim())
    .join('\n');
}

const filePath = process.argv[2];
if (!filePath) { console.error('Usage: node debug-pdf.js <path>'); process.exit(1); }

(async () => {
  const data  = await pdfParse(fs.readFileSync(filePath), { pagerender: renderPageWithPositions });
  const lines = data.text.split('\n').map(l => l.trim()).filter(Boolean);

  console.log(`\n📄 ${lines.length} lines extracted\n`);
  lines.slice(0, 30).forEach((l, i) => console.log(`[${String(i).padStart(3,'0')}] ${l}`));

  console.log('\n── Lines starting with a number ──');
  lines.filter(l => /^\d/.test(l)).slice(0, 10).forEach((l, i) => {
    const tokens = l.split(/\s+/);
    console.log(`[${i}] tokens=${tokens.length}: ${tokens.join(' | ')}`);
  });
})();
