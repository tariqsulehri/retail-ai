// ============================================================
// Shop Sale Routes
// CSV: year, month, shop, department, dispatch, cutting, wastage
// 214 shops | 22 departments | 2023-2026 | 94,849 rows
// ============================================================

const express   = require('express')
const router    = express.Router()
const multer    = require('multer')
const fs        = require('fs')
const readline  = require('readline')
const { PrismaClient } = require('@prisma/client')
const chatService = require('../../rag/shopSaleChatService')

const prisma = new PrismaClient()
const upload = multer({ dest: '/tmp/shop-sale-uploads/' })

// ── helpers ──────────────────────────────────────────────────
const flt  = v  => parseFloat(v) || 0
const code = id => id.split('-').pop()   // "30-02-0004-0001-10042" → "10042"

// ── POST /api/shop-sale/ingest  (CSV upload) ─────────────────
router.post('/ingest', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' })

  const rl      = readline.createInterface({ input: fs.createReadStream(req.file.path) })
  const rows    = []
  let   header  = true
  let   skipped = 0
  let   total   = 0

  for await (const line of rl) {
    if (header) { header = false; continue }
    const [year, month, shop, dept, dispatch, cutting, wastage] = line.split(',')
    if (!year || !shop || !dept) continue
    total++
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

    // batch upsert every 2000 rows
    if (rows.length >= 2000) {
      const res2 = await upsertBatch(rows.splice(0))
      skipped += res2.skipped
    }
  }

  if (rows.length) {
    const res2 = await upsertBatch(rows)
    skipped += res2.skipped
  }

  // refresh materialized views
  try { await prisma.$executeRawUnsafe('SELECT refresh_shop_views()') } catch (_) {}

  fs.unlink(req.file.path, () => {})
  res.json({ ok: true, total, inserted: total - skipped, skipped })
})

async function upsertBatch(rows) {
  let skipped = 0
  await Promise.all(rows.map(async r => {
    try {
      await prisma.shopSale.upsert({
        where: { uq_shop_sale: { year: r.year, month: r.month, shopId: r.shopId, department: r.department } },
        update: { dispatch: r.dispatch, cutting: r.cutting, wastage: r.wastage },
        create: r,
      })
    } catch (_) { skipped++ }
  }))
  return { skipped }
}

// ── GET /api/shop-sale/summary  ───────────────────────────────
// Overall KPIs: totals, rates, YoY
router.get('/summary', async (req, res) => {
  const { year } = req.query

  const where = year ? { year: parseInt(year) } : {}

  const agg = await prisma.shopSale.aggregate({
    where,
    _sum: { dispatch: true, cutting: true, wastage: true },
    _count: { id: true },
  })

  const dispatch = parseFloat(agg._sum.dispatch || 0)
  const cutting  = parseFloat(agg._sum.cutting  || 0)
  const wastage  = parseFloat(agg._sum.wastage  || 0)
  const net      = dispatch - cutting - wastage

  // YoY: compare current year vs prev year
  const years = await prisma.shopSale.groupBy({
    by: ['year'],
    _sum: { dispatch: true, wastage: true, cutting: true },
    orderBy: { year: 'asc' },
  })

  const yoyData = years.map(y => ({
    year:     y.year,
    dispatch: parseFloat(y._sum.dispatch || 0),
    wastage:  parseFloat(y._sum.wastage  || 0),
    cutting:  parseFloat(y._sum.cutting  || 0),
    net:      parseFloat(y._sum.dispatch || 0) - parseFloat(y._sum.cutting || 0) - parseFloat(y._sum.wastage || 0),
  }))

  res.json({
    dispatch,
    cutting,
    wastage,
    net,
    wastagePct:    dispatch > 0 ? +(wastage  / dispatch * 100).toFixed(2) : 0,
    cuttingPct:    dispatch > 0 ? +(cutting  / dispatch * 100).toFixed(2) : 0,
    efficiencyPct: dispatch > 0 ? +(net      / dispatch * 100).toFixed(2) : 0,
    rowCount:      agg._count.id,
    yoy:           yoyData,
  })
})

// ── GET /api/shop-sale/trend  ─────────────────────────────────
// Monthly trend per year (multi-line chart data)
router.get('/trend', async (req, res) => {
  const rows = await prisma.shopSale.groupBy({
    by: ['year', 'month'],
    _sum: { dispatch: true, wastage: true, cutting: true },
    orderBy: [{ year: 'asc' }, { month: 'asc' }],
  })

  // reshape: { year → [{ month, dispatch, wastage, net }] }
  const byYear = {}
  for (const r of rows) {
    if (!byYear[r.year]) byYear[r.year] = Array(12).fill(null).map((_, i) => ({ month: i + 1, dispatch: 0, wastage: 0, cutting: 0, net: 0 }))
    const d = parseFloat(r._sum.dispatch || 0)
    const w = parseFloat(r._sum.wastage  || 0)
    const c = parseFloat(r._sum.cutting  || 0)
    byYear[r.year][r.month - 1] = { month: r.month, dispatch: d, wastage: w, cutting: c, net: d - w - c }
  }

  res.json(byYear)
})

// ── GET /api/shop-sale/by-shop  ───────────────────────────────
// Per-shop aggregates: top/bottom performers
router.get('/by-shop', async (req, res) => {
  const { year, limit = 20 } = req.query
  const where = year ? { year: parseInt(year) } : {}

  const rows = await prisma.shopSale.groupBy({
    by: ['shopId', 'shopCode'],
    where,
    _sum: { dispatch: true, wastage: true, cutting: true },
    orderBy: { _sum: { dispatch: 'desc' } },
  })

  const shops = rows.map(r => {
    const d = parseFloat(r._sum.dispatch || 0)
    const w = parseFloat(r._sum.wastage  || 0)
    const c = parseFloat(r._sum.cutting  || 0)
    return {
      shopId:       r.shopId,
      shopCode:     r.shopCode,
      dispatch:     d,
      wastage:      w,
      cutting:      c,
      net:          d - w - c,
      wastagePct:   d > 0 ? +(w / d * 100).toFixed(2) : 0,
      efficiencyPct:d > 0 ? +((d - w - c) / d * 100).toFixed(2) : 0,
    }
  })

  const n    = parseInt(limit)
  const top  = shops.slice(0, n)
  const bot  = [...shops].sort((a, b) => a.dispatch - b.dispatch).slice(0, n)
  const worst= [...shops].sort((a, b) => b.wastagePct - a.wastagePct).slice(0, n)

  res.json({ top, bottom: bot, highWastage: worst, total: shops.length })
})

// ── GET /api/shop-sale/by-dept  ───────────────────────────────
router.get('/by-dept', async (req, res) => {
  const { year } = req.query
  const where = year ? { year: parseInt(year) } : {}

  const rows = await prisma.shopSale.groupBy({
    by: ['department'],
    where,
    _sum: { dispatch: true, wastage: true, cutting: true },
    orderBy: { _sum: { dispatch: 'desc' } },
  })

  res.json(rows.map(r => {
    const d = parseFloat(r._sum.dispatch || 0)
    const w = parseFloat(r._sum.wastage  || 0)
    const c = parseFloat(r._sum.cutting  || 0)
    return {
      department: r.department,
      dispatch:   d,
      wastage:    w,
      cutting:    c,
      net:        d - w - c,
      wastagePct: d > 0 ? +(w / d * 100).toFixed(2) : 0,
    }
  }))
})

// ── GET /api/shop-sale/heatmap  ───────────────────────────────
// dept × month wastage% grid for a given year
router.get('/heatmap', async (req, res) => {
  const { year = 2024 } = req.query

  const rows = await prisma.shopSale.groupBy({
    by: ['department', 'month'],
    where: { year: parseInt(year) },
    _sum: { dispatch: true, wastage: true },
    orderBy: [{ department: 'asc' }, { month: 'asc' }],
  })

  // shape: { dept → [12 wastage% values] }
  const grid = {}
  for (const r of rows) {
    if (!grid[r.department]) grid[r.department] = Array(12).fill(0)
    const d = parseFloat(r._sum.dispatch || 0)
    const w = parseFloat(r._sum.wastage  || 0)
    grid[r.department][r.month - 1] = d > 0 ? +(w / d * 100).toFixed(2) : 0
  }

  res.json(grid)
})

// ── GET /api/shop-sale/scatter  ───────────────────────────────
// dispatch vs wastage% per shop (bubble chart)
router.get('/scatter', async (req, res) => {
  const { year } = req.query
  const where = year ? { year: parseInt(year) } : {}

  const rows = await prisma.shopSale.groupBy({
    by: ['shopId', 'shopCode'],
    where,
    _sum: { dispatch: true, wastage: true, cutting: true },
  })

  res.json(rows.map(r => {
    const d = parseFloat(r._sum.dispatch || 0)
    const w = parseFloat(r._sum.wastage  || 0)
    const c = parseFloat(r._sum.cutting  || 0)
    return {
      shopCode:   r.shopCode,
      dispatch:   Math.round(d / 1e6 * 100) / 100,   // in millions
      wastagePct: d > 0 ? +(w / d * 100).toFixed(2) : 0,
      net:        Math.round((d - w - c) / 1e6 * 100) / 100,
    }
  }).filter(s => s.dispatch > 0))
})

// ── GET /api/shop-sale/shop/:shopCode  ────────────────────────
// Detail for one shop: monthly trend + dept breakdown
router.get('/shop/:shopCode', async (req, res) => {
  const { shopCode } = req.params

  const rows = await prisma.shopSale.findMany({
    where: { shopCode },
    orderBy: [{ year: 'asc' }, { month: 'asc' }],
  })

  if (!rows.length) return res.status(404).json({ error: 'Shop not found' })

  const byMonth  = {}
  const byDept   = {}

  for (const r of rows) {
    const key = `${r.year}-${String(r.month).padStart(2,'0')}`
    if (!byMonth[key]) byMonth[key] = { dispatch: 0, wastage: 0, cutting: 0 }
    byMonth[key].dispatch += parseFloat(r.dispatch)
    byMonth[key].wastage  += parseFloat(r.wastage)
    byMonth[key].cutting  += parseFloat(r.cutting)

    if (!byDept[r.department]) byDept[r.department] = { dispatch: 0, wastage: 0, cutting: 0 }
    byDept[r.department].dispatch += parseFloat(r.dispatch)
    byDept[r.department].wastage  += parseFloat(r.wastage)
    byDept[r.department].cutting  += parseFloat(r.cutting)
  }

  const total = rows.reduce((a, r) => ({
    dispatch: a.dispatch + parseFloat(r.dispatch),
    wastage:  a.wastage  + parseFloat(r.wastage),
    cutting:  a.cutting  + parseFloat(r.cutting),
  }), { dispatch: 0, wastage: 0, cutting: 0 })

  res.json({
    shopCode,
    shopId: rows[0].shopId,
    total: { ...total, net: total.dispatch - total.wastage - total.cutting,
      wastagePct: total.dispatch > 0 ? +(total.wastage / total.dispatch * 100).toFixed(2) : 0 },
    byMonth,
    byDept: Object.entries(byDept).map(([dept, v]) => ({
      department: dept,
      ...v,
      net: v.dispatch - v.wastage - v.cutting,
      wastagePct: v.dispatch > 0 ? +(v.wastage / v.dispatch * 100).toFixed(2) : 0,
    })).sort((a, b) => b.dispatch - a.dispatch),
  })
})

// ── POST /api/shop-sale/chat  ─────────────────────────────────
// Sales AI Assistant — answers questions about shop_sales data
router.post('/chat', async (req, res) => {
  const { question, locale = 'en', history = [] } = req.body
  if (!question?.trim()) return res.status(400).json({ error: 'question is required' })

  try {
    const result = await chatService.query({ question, locale, history })
    res.json(result)
  } catch (err) {
    console.error('[ShopSaleChat]', err.message)
    res.status(500).json({ error: err.message })
  }
})

module.exports = router
