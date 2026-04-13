/**
 * @fileoverview Express Server — Entry Point
 *
 * Bootstraps all middleware, routes, and the HTTP server.
 *
 * Route map:
 *   /health              — liveness probe      (no auth required)
 *   /health/deep         — deep dependency check (DB + Redis)
 *   /api/ingest/*        — PDF/CSV upload, ingestion logs, source management
 *   /api/analytics/*     — KPIs, branches, items, hierarchy, compare
 *   /api/rag/*           — AI chat + RAG query + embedding (Phase 5 ✓)
 *   /api/voice/*         — Whisper STT                   (Phase 6)
 *   /api/auth/*          — JWT login/logout     (Phase 8)
 *
 * Middleware execution order (must not be changed):
 *   helmet → compression → cors → body-parser → logger → routes → 404 → error
 */

require('dotenv').config({ path: require('path').join(__dirname, '../.env') })

const express     = require('express')
const cors        = require('cors')
const helmet      = require('helmet')
const compression = require('compression')

// ── Route modules ─────────────────────────────────────────────
const ingestRoutes    = require('./api/routes/ingest')
const analyticsRoutes = require('./api/routes/analytics')
const ragRoutes       = require('./api/routes/rag')       // Phase 5 — AI chat + RAG query
const shopSaleRoutes  = require('./api/routes/shopSale')  // Shop Sale CSV analytics
// Uncomment as each phase is completed:
// const voiceRoutes  = require('./api/routes/voice')    // Phase 6
// const authRoutes   = require('./api/routes/auth')     // Phase 8

const app  = express()
const PORT = process.env.PORT || 3001

// ---------------------------------------------------------------------------
// Security & Performance Middleware
// ---------------------------------------------------------------------------

/**
 * helmet — sets security HTTP headers (XSS, clickjacking, MIME sniffing, etc.)
 * Applied first so every response is protected regardless of route.
 */
app.use(helmet())

/**
 * compression — gzip-compresses responses above 1KB.
 * Especially useful for large analytics JSON payloads.
 */
app.use(compression())

/**
 * cors — only allows requests from the configured frontend origin.
 * credentials:true allows the browser to send JWT cookies if used.
 */
app.use(cors({
  origin:      true,   // allow all origins (dev + tunnel access)
  credentials: true,
}))

/**
 * Body parsers — JSON (API calls) and URL-encoded (form submissions).
 * File uploads use multipart/form-data, handled by multer per-route.
 */
app.use(express.json({ limit: '10mb' }))
app.use(express.urlencoded({ extended: true }))

// ---------------------------------------------------------------------------
// Development Request Logger
// ---------------------------------------------------------------------------

if (process.env.NODE_ENV !== 'production') {
  /**
   * Logs every request with: status | method | path | response time
   * Green = success (2xx/3xx), Red = error (4xx/5xx)
   * Replace with Winston/Morgan for production-grade logging.
   */
  app.use((req, res, next) => {
    const start = Date.now()
    res.on('finish', () => {
      const ms     = Date.now() - start
      const colour = res.statusCode >= 400 ? '\x1b[31m' : '\x1b[32m'
      console.log(`${colour}${res.statusCode}\x1b[0m ${req.method} ${req.path} — ${ms}ms`)
    })
    next()
  })
}

// ---------------------------------------------------------------------------
// Health Checks
// ---------------------------------------------------------------------------

/**
 * @route  GET /health
 * @desc   Shallow liveness probe — just confirms Node process is running.
 *         Used by Docker HEALTHCHECK and Kubernetes liveness probes.
 */
app.get('/health', (req, res) => {
  res.json({
    status:  'ok',
    service: 'retail-ai-backend',
    version: '1.0.0',
    time:    new Date().toISOString(),
    env:     process.env.NODE_ENV || 'development',
  })
})

/**
 * @route  GET /health/deep
 * @desc   Deep readiness probe — verifies PostgreSQL and Redis are reachable.
 *         Returns 503 if any dependency is down so load balancers stop routing.
 */
app.get('/health/deep', async (req, res) => {
  const { PrismaClient } = require('@prisma/client')
  const prisma = new PrismaClient()
  const checks = { database: false, redis: false }

  try {
    await prisma.$queryRaw`SELECT 1`   // minimal DB round-trip
    checks.database = true
  } catch (err) {
    console.error('DB health check failed:', err.message)
  } finally {
    await prisma.$disconnect()
  }

  try {
    // Dynamically import to avoid crashing if Redis is not yet configured
    const Redis = require('ioredis')
    const ping  = new Redis(process.env.REDIS_URL || 'redis://localhost:6379')
    const pong  = await ping.ping()
    checks.redis = pong === 'PONG'
    ping.disconnect()
  } catch (err) {
    console.error('Redis health check failed:', err.message)
  }

  const healthy = Object.values(checks).every(Boolean)
  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'degraded',
    checks,
    time:   new Date().toISOString(),
  })
})

// ---------------------------------------------------------------------------
// API Routes
// ---------------------------------------------------------------------------

/**
 * Ingestion — PDF/CSV upload + ingestion audit log + data source registry.
 * After a successful upload, the ingest route calls cache.clearAll() so
 * the analytics cache reflects the new data on the next request.
 */
app.use('/api/ingest',    ingestRoutes)

/**
 * Analytics — all read-only dashboard endpoints.
 * Backed by Redis cache (locale-aware); cleared on each ingestion event.
 */
app.use('/api/analytics', analyticsRoutes)

/**
 * RAG (Phase 5) — AI chat, vector search, and document embedding.
 *   POST /api/rag/query        — user question → AI answer (RAG pipeline)
 *   POST /api/rag/embed/:docId — trigger embedding for a specific document
 *   POST /api/rag/embed/all    — embed all pending documents (backfill)
 *   GET  /api/rag/tools        — list available agent tools
 *   GET  /api/rag/status       — check Ollama model availability
 */
app.use('/api/rag', ragRoutes)

/**
 * Shop Sale — CSV-driven shop/department analytics
 * POST /api/shop-sale/ingest     — upload CSV
 * GET  /api/shop-sale/summary    — KPI totals
 * GET  /api/shop-sale/trend      — monthly trend by year
 * GET  /api/shop-sale/by-shop    — shop performance top/bottom
 * GET  /api/shop-sale/by-dept    — department breakdown
 * GET  /api/shop-sale/heatmap    — dept × month wastage heatmap
 * GET  /api/shop-sale/scatter    — dispatch vs wastage scatter
 * GET  /api/shop-sale/shop/:id   — single shop detail
 */
app.use('/api/shop-sale', shopSaleRoutes)

// app.use('/api/voice',  voiceRoutes)  // Phase 6 — Whisper speech-to-text
// app.use('/api/auth',   authRoutes)   // Phase 8 — JWT auth, user management

// ---------------------------------------------------------------------------
// 404 — Unknown Route
// ---------------------------------------------------------------------------

/**
 * Catches requests that did not match any route.
 * Returns consistent JSON 404 instead of Express's default HTML.
 */
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error:   `Route not found: ${req.method} ${req.path}`,
  })
})

// ---------------------------------------------------------------------------
// Global Error Handler
// ---------------------------------------------------------------------------

/**
 * Catches any error forwarded via next(err) from route handlers.
 * In production, hides stack traces from the client for security.
 * The full error is always logged server-side.
 *
 * NOTE: The 4-argument signature is required by Express — do not remove `next`.
 */
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(`[Error] ${req.method} ${req.path} →`, err.message)

  // Print stack trace only in development to aid debugging
  if (process.env.NODE_ENV !== 'production') console.error(err.stack)

  res.status(err.status || 500).json({
    success: false,
    // Sanitise error message in production to avoid leaking internals
    error: process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message,
  })
})

// ---------------------------------------------------------------------------
// Start Server
// ---------------------------------------------------------------------------

app.listen(PORT, '0.0.0.0', () => {
  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
  console.log(`  🚀  Retail AI Backend — http://localhost:${PORT}`)
  console.log(`  🌍  Env      : ${process.env.NODE_ENV || 'development'}`)
  console.log(`  🗄️   DB       : ${process.env.DATABASE_URL?.split('@')[1]?.split('/')[0] || 'localhost'}`)
  console.log(`  🤖  LLM      : ${process.env.OLLAMA_MODEL || 'llama3'}`)
  console.log(`  🌐  Locales  : ${process.env.SUPPORTED_LOCALES || 'en, ar, ur, fr'}`)
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n')
})

module.exports = app
