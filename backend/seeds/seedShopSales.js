// ============================================================
// Seed shop_sales table from CSV
// Run: node seeds/seedShopSales.js
// ============================================================

require('dotenv').config()
const { PrismaClient } = require('@prisma/client')
const fs       = require('fs')
const readline = require('readline')
const path     = require('path')

const prisma = new PrismaClient()
const CSV    = path.join(__dirname, 'shop_sales.csv')
const BATCH  = 1000

const flt  = v  => parseFloat(v) || 0
const code = id => id.split('-').pop()

async function seed() {
  console.log('🌱  Seeding shop_sales from CSV...')
  const rl = readline.createInterface({ input: fs.createReadStream(CSV) })

  let header  = true
  let rows    = []
  let total   = 0
  let inserted = 0

  for await (const line of rl) {
    // strip BOM
    const clean = line.replace(/^\ufeff/, '')
    if (header) { header = false; continue }

    const parts = clean.split(',')
    if (parts.length < 7) continue

    const [year, month, shop, dept, dispatch, cutting, wastage] = parts
    rows.push({
      year:       parseInt(year),
      month:      parseInt(month),
      shopId:     shop.trim(),
      shopCode:   code(shop.trim()),
      department: dept.trim(),
      dispatch:   flt(dispatch),
      cutting:    flt(cutting),
      wastage:    flt(wastage),
    })
    total++

    if (rows.length >= BATCH) {
      await flush(rows.splice(0))
      inserted += BATCH
      process.stdout.write(`\r   ${inserted.toLocaleString()} / ${total.toLocaleString()} rows...`)
    }
  }

  if (rows.length) {
    await flush(rows)
    inserted += rows.length
  }

  console.log(`\n✅  Done — ${total.toLocaleString()} rows processed, ${inserted.toLocaleString()} inserted/updated`)

  // refresh materialized views
  try {
    await prisma.$executeRawUnsafe('SELECT refresh_shop_views()')
    console.log('✅  Materialized views refreshed')
  } catch (e) {
    console.warn('⚠️  Could not refresh views (run migrations first):', e.message)
  }

  await prisma.$disconnect()
}

async function flush(rows) {
  await prisma.$transaction(
    rows.map(r =>
      prisma.shopSale.upsert({
        where: {
          uq_shop_sale: { year: r.year, month: r.month, shopId: r.shopId, department: r.department }
        },
        update: { dispatch: r.dispatch, cutting: r.cutting, wastage: r.wastage },
        create: r,
      })
    )
  )
}

seed().catch(e => { console.error(e); process.exit(1) })
