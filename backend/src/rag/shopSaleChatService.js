// ============================================================
// Shop Sale Chat Service
// Answers natural-language questions about shop_sales data.
//
// Pipeline:
//   question → intent detection → targeted DB queries
//           → structured context → LLM → JSON response
//
// Data: 214 shops | 22 departments | 2023–2026 | ~94K rows
// LLM:  same OpenAI / Ollama backend as main RAG service
// ============================================================

const OpenAI        = require('openai')
const { PrismaClient } = require('@prisma/client')

const prisma = new PrismaClient()
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })

const MODEL     = process.env.OPENAI_CHAT_MODEL || 'gpt-4o-mini'
const MAX_TOKENS= parseInt(process.env.RAG_MAX_TOKENS || '1200', 10)

// ── Helpers ───────────────────────────────────────────────────
const flt  = v => parseFloat(v) || 0
const fmtN = v => Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 })
const fmtM = v => v >= 1e9 ? `${(v/1e9).toFixed(2)}B` : v >= 1e6 ? `${(v/1e6).toFixed(2)}M` : fmtN(v)
const pct  = (a, b) => b > 0 ? `${(a / b * 100).toFixed(2)}%` : '0%'

// ── Intent detection ──────────────────────────────────────────
function detectIntent(q) {
  const t = q.toLowerCase()
  return {
    wantsTop:      /top|best|highest|leading|most dispatch/i.test(t),
    wantsBottom:   /bottom|worst|lowest|poor|least|under.?perform/i.test(t),
    wantsWastage:  /wastag|waste|loss|ineffi/i.test(t),
    wantsDept:     /dept|department|category|categor/i.test(t),
    wantsTrend:    /trend|monthly|month|growth|over time|year|annual|2023|2024|2025|2026/i.test(t),
    wantsCompare:  /compar|vs|versus|differ/i.test(t),
    wantsShop:     /shop\s*[\-#]?\s*\d+|s\-\d{5}/i.test(t),
    wantsSummary:  /summar|overview|total|overall|kpi|grand/i.test(t),
    yearFilter:    (t.match(/\b(2023|2024|2025|2026)\b/g) || []).map(Number),
    shopCode:      (t.match(/\b1\d{4}\b/g) || []),
  }
}

// ── DB context builders ───────────────────────────────────────

async function fetchSummary(year) {
  const where = year ? { year } : {}
  const agg   = await prisma.shopSale.aggregate({
    where,
    _sum: { dispatch: true, wastage: true, cutting: true },
  })
  const d = flt(agg._sum.dispatch); const w = flt(agg._sum.wastage); const c = flt(agg._sum.cutting)
  return { dispatch: d, wastage: w, cutting: c, net: d - w - c,
    wastagePct: pct(w, d), cuttingPct: pct(c, d),
    efficiencyPct: pct(d - w - c, d) }
}

async function fetchTopShops(n = 10, year) {
  const where = year ? { year } : {}
  const rows  = await prisma.shopSale.groupBy({
    by: ['shopCode'], where,
    _sum: { dispatch: true, wastage: true, cutting: true },
    orderBy: { _sum: { dispatch: 'desc' } }, take: n,
  })
  return rows.map(r => {
    const d = flt(r._sum.dispatch); const w = flt(r._sum.wastage); const c = flt(r._sum.cutting)
    return { shopCode: r.shopCode, dispatch: d, wastage: w, cutting: c,
      net: d - w - c, wastagePct: pct(w, d) }
  })
}

async function fetchBottomShops(n = 10, year) {
  const where = year ? { year } : {}
  const rows  = await prisma.shopSale.groupBy({
    by: ['shopCode'], where,
    _sum: { dispatch: true, wastage: true, cutting: true },
    orderBy: { _sum: { dispatch: 'asc' } }, take: n,
  })
  return rows.map(r => {
    const d = flt(r._sum.dispatch); const w = flt(r._sum.wastage); const c = flt(r._sum.cutting)
    return { shopCode: r.shopCode, dispatch: d, wastage: w, cutting: c,
      net: d - w - c, wastagePct: pct(w, d) }
  })
}

async function fetchHighWastageShops(n = 10, year) {
  const where = year ? { year } : {}
  const rows  = await prisma.shopSale.groupBy({
    by: ['shopCode'], where,
    _sum: { dispatch: true, wastage: true, cutting: true },
  })
  return rows.map(r => {
    const d = flt(r._sum.dispatch); const w = flt(r._sum.wastage); const c = flt(r._sum.cutting)
    return { shopCode: r.shopCode, dispatch: d, wastage: w, cutting: c,
      net: d - w - c, wastageRaw: w, wastagePct: d > 0 ? w / d * 100 : 0 }
  })
  .sort((a, b) => b.wastagePct - a.wastagePct)
  .slice(0, n)
  .map(s => ({ ...s, wastagePct: `${s.wastagePct.toFixed(2)}%` }))
}

async function fetchDeptBreakdown(year) {
  const where = year ? { year } : {}
  const rows  = await prisma.shopSale.groupBy({
    by: ['department'], where,
    _sum: { dispatch: true, wastage: true, cutting: true },
    orderBy: { _sum: { dispatch: 'desc' } },
  })
  return rows.map(r => {
    const d = flt(r._sum.dispatch); const w = flt(r._sum.wastage); const c = flt(r._sum.cutting)
    return { department: r.department, dispatch: d, wastage: w,
      net: d - w - c, wastagePct: pct(w, d) }
  })
}

async function fetchYearlyTrend() {
  const rows = await prisma.shopSale.groupBy({
    by: ['year'],
    _sum: { dispatch: true, wastage: true, cutting: true },
    orderBy: { year: 'asc' },
  })
  return rows.map(r => {
    const d = flt(r._sum.dispatch); const w = flt(r._sum.wastage); const c = flt(r._sum.cutting)
    return { year: r.year, dispatch: d, wastage: w, net: d - w - c, wastagePct: pct(w, d) }
  })
}

async function fetchMonthlyTrend(year) {
  const where = year ? { year } : {}
  const rows  = await prisma.shopSale.groupBy({
    by: ['year', 'month'], where,
    _sum: { dispatch: true, wastage: true, cutting: true },
    orderBy: [{ year: 'asc' }, { month: 'asc' }],
  })
  return rows.map(r => {
    const d = flt(r._sum.dispatch); const w = flt(r._sum.wastage); const c = flt(r._sum.cutting)
    return { year: r.year, month: r.month, dispatch: d, wastage: w, net: d - w - c }
  })
}

async function fetchShopDetail(shopCode) {
  const rows = await prisma.shopSale.findMany({ where: { shopCode } })
  if (!rows.length) return null
  const byDept = {}
  let total = { dispatch: 0, wastage: 0, cutting: 0 }
  for (const r of rows) {
    const d = flt(r.dispatch); const w = flt(r.wastage); const c = flt(r.cutting)
    total.dispatch += d; total.wastage += w; total.cutting += c
    if (!byDept[r.department]) byDept[r.department] = { dispatch: 0, wastage: 0, cutting: 0 }
    byDept[r.department].dispatch += d
    byDept[r.department].wastage  += w
    byDept[r.department].cutting  += c
  }
  return {
    shopCode, shopId: rows[0].shopId,
    total: { ...total, net: total.dispatch - total.wastage - total.cutting,
      wastagePct: pct(total.wastage, total.dispatch) },
    topDepts: Object.entries(byDept)
      .sort((a, b) => b[1].dispatch - a[1].dispatch).slice(0, 8)
      .map(([dept, v]) => ({ dept, dispatch: v.dispatch, wastagePct: pct(v.wastage, v.dispatch) })),
  }
}

// ── Context assembler ─────────────────────────────────────────
async function buildContext(question, intent) {
  const yr  = intent.yearFilter[0] || null
  const parts = []

  // Always include summary
  const summary = await fetchSummary(yr)
  parts.push(`=== GRAND SUMMARY${yr ? ` (${yr})` : ' (All Years)'} ===`)
  parts.push(`Total Dispatch  : ${fmtM(summary.dispatch)}`)
  parts.push(`Net Sale        : ${fmtM(summary.net)}`)
  parts.push(`Total Wastage   : ${fmtM(summary.wastage)} (${summary.wastagePct})`)
  parts.push(`Total Cutting   : ${fmtM(summary.cutting)} (${summary.cuttingPct})`)
  parts.push(`Efficiency      : ${summary.efficiencyPct}`)
  parts.push('')

  // Yearly trend always
  const yearly = await fetchYearlyTrend()
  parts.push('=== ANNUAL TREND ===')
  parts.push('Year  | Dispatch      | Net Sale      | Wastage%')
  parts.push('------|---------------|---------------|----------')
  yearly.forEach(r => parts.push(
    `${r.year}  | ${fmtM(r.dispatch).padEnd(13)} | ${fmtM(r.net).padEnd(13)} | ${r.wastagePct}`
  ))
  parts.push('')

  // Top shops
  if (intent.wantsTop || intent.wantsSummary || intent.wantsCompare) {
    const top = await fetchTopShops(10, yr)
    parts.push('=== TOP 10 SHOPS BY DISPATCH ===')
    parts.push('Shop   | Dispatch      | Net Sale      | Wastage%')
    parts.push('-------|---------------|---------------|----------')
    top.forEach(s => parts.push(
      `S-${s.shopCode} | ${fmtM(s.dispatch).padEnd(13)} | ${fmtM(s.net).padEnd(13)} | ${s.wastagePct}`
    ))
    parts.push('')
  }

  // Bottom shops
  if (intent.wantsBottom || intent.wantsSummary) {
    const bot = await fetchBottomShops(10, yr)
    parts.push('=== BOTTOM 10 SHOPS BY DISPATCH ===')
    parts.push('Shop   | Dispatch      | Net Sale      | Wastage%')
    parts.push('-------|---------------|---------------|----------')
    bot.forEach(s => parts.push(
      `S-${s.shopCode} | ${fmtM(s.dispatch).padEnd(13)} | ${fmtM(s.net).padEnd(13)} | ${s.wastagePct}`
    ))
    parts.push('')
  }

  // High wastage
  if (intent.wantsWastage) {
    const wst = await fetchHighWastageShops(10, yr)
    parts.push('=== TOP 10 HIGH WASTAGE SHOPS ===')
    parts.push('Shop   | Dispatch      | Wastage       | Wastage%')
    parts.push('-------|---------------|---------------|----------')
    wst.forEach(s => parts.push(
      `S-${s.shopCode} | ${fmtM(s.dispatch).padEnd(13)} | ${fmtM(s.wastage).padEnd(13)} | ${s.wastagePct}`
    ))
    parts.push('')
  }

  // Department breakdown
  if (intent.wantsDept || intent.wantsSummary || intent.wantsWastage) {
    const depts = await fetchDeptBreakdown(yr)
    parts.push('=== DEPARTMENT BREAKDOWN ===')
    parts.push('Dept  | Dispatch      | Net Sale      | Wastage%')
    parts.push('------|---------------|---------------|----------')
    depts.forEach(d => parts.push(
      `${d.department.padEnd(5)} | ${fmtM(d.dispatch).padEnd(13)} | ${fmtM(d.net).padEnd(13)} | ${d.wastagePct}`
    ))
    parts.push('')
  }

  // Monthly trend
  if (intent.wantsTrend) {
    const monthly = await fetchMonthlyTrend(yr)
    const MONTHS = ['','Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
    parts.push(`=== MONTHLY TREND${yr ? ` (${yr})` : ''} ===`)
    parts.push('Period      | Dispatch      | Net Sale')
    parts.push('------------|---------------|-------------')
    monthly.forEach(r => parts.push(
      `${r.year}-${MONTHS[r.month].padEnd(3)} | ${fmtM(r.dispatch).padEnd(13)} | ${fmtM(r.net)}`
    ))
    parts.push('')
  }

  // Specific shop detail
  if (intent.wantsShop && intent.shopCode.length) {
    for (const code of intent.shopCode.slice(0, 2)) {
      const detail = await fetchShopDetail(code)
      if (!detail) continue
      parts.push(`=== SHOP S-${code} DETAIL ===`)
      parts.push(`Total Dispatch : ${fmtM(detail.total.dispatch)}`)
      parts.push(`Net Sale       : ${fmtM(detail.total.net)}`)
      parts.push(`Wastage        : ${fmtM(detail.total.wastage)} (${detail.total.wastagePct})`)
      parts.push('Top Departments:')
      detail.topDepts.forEach(d => parts.push(`  ${d.dept}: ${fmtM(d.dispatch)} | wastage ${d.wastagePct}`))
      parts.push('')
    }
  }

  return parts.join('\n')
}

// ── System prompt ─────────────────────────────────────────────
function buildSystemPrompt(locale) {
  const lang = { en: 'English', ur: 'Urdu' }[locale] || 'English'
  return `You are a Senior Sales Analytics AI for a retail company.
You analyse shop-level sales data: dispatch, cutting, wastage, and net sale.
214 shops | 22 departments | Data from 2023 to 2026.

METRICS DEFINED:
- Dispatch   = total goods sent to shops (gross sales value)
- Wastage    = goods damaged/expired/lost — should be minimized
- Cutting    = goods returned/adjusted
- Net Sale   = Dispatch − Wastage − Cutting (actual revenue)
- Efficiency = Net Sale / Dispatch × 100% (higher is better)
- Wastage%   = Wastage / Dispatch × 100% (lower is better — target: <3%)

RESPONSE LANGUAGE: ${lang} only. Never mix languages.

OUTPUT FORMAT (strict JSON, no text outside):
{
  "answer": "<full markdown response with tables where appropriate>",
  "confidence": "high" | "medium" | "low",
  "sources": ["<data source cited>"],
  "followUpSuggestions": ["<relevant follow-up question>", "<another suggestion>"]
}

RULES:
- Use ONLY the provided ANALYTICS DATA — never invent numbers
- Always include a markdown table when comparing multiple items
- Highlight risk areas (wastage > 5%) in your response
- Be concise, executive-level, actionable
- confidence = high if data is directly cited, medium if inferred, low if insufficient`
}

// ── Main query function ───────────────────────────────────────
async function query({ question, locale = 'en', history = [] }) {
  const intent  = detectIntent(question)
  const context = await buildContext(question, intent)

  const messages = [
    { role: 'system', content: buildSystemPrompt(locale) },
    ...history.slice(-6),
    {
      role: 'user',
      content: `ANALYTICS DATA:\n\n${context}\n\nQuestion: ${question}`,
    },
  ]

  let raw
  try {
    const res = await openai.chat.completions.create({
      model: MODEL,
      messages,
      temperature: 0.1,
      max_tokens: MAX_TOKENS,
      response_format: { type: 'json_object' },
    })
    raw = res.choices?.[0]?.message?.content || ''
  } catch (err) {
    return {
      answer: `Sales AI unavailable: ${err.message}`,
      confidence: 'low', sources: [], followUpSuggestions: [], locale,
    }
  }

  // Parse JSON response
  try {
    const parsed = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || raw)
    return {
      answer:               parsed.answer               || raw,
      confidence:           parsed.confidence           || 'medium',
      sources:              parsed.sources              || ['shop_sales database'],
      followUpSuggestions:  parsed.followUpSuggestions  || [],
      locale,
    }
  } catch {
    return { answer: raw, confidence: 'low', sources: [], followUpSuggestions: [], locale }
  }
}

module.exports = { query }
