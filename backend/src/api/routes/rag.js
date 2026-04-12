/**
 * @fileoverview RAG API Routes — Phase 5 AI Chat Endpoints
 *
 * Exposes the RAG (Retrieval-Augmented Generation) engine as HTTP endpoints.
 * All routes delegate to ragService for the actual AI logic.
 *
 * Route map:
 *   POST /api/rag/query          — Main AI chat: question → answer
 *   POST /api/rag/embed/:docId   — Manually trigger embedding for a document
 *   POST /api/rag/embed/all      — Embed all un-embedded documents
 *   GET  /api/rag/tools          — List available agent tools (introspection)
 *   GET  /api/rag/status         — Ollama model availability check
 *
 * Authentication:
 *   All routes require a valid JWT (enforced by auth middleware in Phase 8).
 *   Currently open for MVP — add middleware here when auth is implemented.
 *
 * Rate limiting:
 *   POST /api/rag/query should be rate-limited (recommended: 10 req/min per user)
 *   to prevent abuse of local LLM resources. Add rate-limit middleware in Phase 8.
 *
 * Request/Response format:
 *   All requests: Content-Type: application/json
 *   All responses: { success: true, data: {...} } or { success: false, error: "..." }
 */

const express = require('express')
const router  = express.Router()

const { query, checkOllamaHealth, TOOLS } = require('../../rag/ragService')
const { embedDocument, embedAllPending }  = require('../../rag/embeddingService')

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Wraps an async route handler and forwards any thrown errors to the
 * Express global error handler middleware, preventing unhandled promise
 * rejections from crashing the process.
 *
 * @param {Function} fn - Async route handler (req, res, next) => Promise
 * @returns {Function} Express middleware
 */
const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next)
}

/**
 * Extracts and validates the locale for the current RAG request.
 *
 * Priority order (same as analytics routes for consistency):
 *   1. ?lang= query parameter
 *   2. Accept-Language header
 *   3. DEFAULT_LOCALE env var
 *   4. 'en' hardcoded fallback
 *
 * @param {import('express').Request} req
 * @returns {string} Validated locale: 'en' | 'ar' | 'ur' | 'fr'
 */
function resolveLocale(req) {
  const supported  = (process.env.SUPPORTED_LOCALES || 'en,ar,ur,fr').split(',')
  const fromQuery  = req.query.lang
  const fromHeader = req.headers['accept-language']?.split(',')[0]?.split('-')[0]
  const fromEnv    = process.env.DEFAULT_LOCALE || 'en'

  return [fromQuery, fromHeader, fromEnv, 'en']
    .find(l => l && supported.includes(l)) || 'en'
}

// ---------------------------------------------------------------------------
// POST /api/rag/query — Main AI Chat Endpoint
// ---------------------------------------------------------------------------

/**
 * @route   POST /api/rag/query
 * @desc    Processes a user question through the full RAG pipeline:
 *          embed question → pgvector search → LLM → structured answer.
 *
 *          The endpoint supports:
 *            - Single-turn: just send { question }
 *            - Multi-turn:  include history array for conversation context
 *            - Tool use:    LLM automatically invokes analytics tools when needed
 *            - Multilingual: question and response can be in any supported language
 *
 * @access  All authenticated roles (rate-limit recommended: 10/min)
 *
 * @body {string}  question              - The user's question (required)
 * @body {string}  [lang]                - Preferred response language ('en'|'ar'|'ur'|'fr')
 * @body {string}  [period='daily']      - Default analytics period for tool calls
 * @body {number}  [documentId]          - Scope vector search to specific document
 * @body {Array}   [history=[]]          - Previous chat turns [{ role, content }]
 *
 * @returns {200} {
 *   success:              true,
 *   data: {
 *     answer:             string,   ← AI response in requested language
 *     confidence:         string,   ← 'high'|'medium'|'low'
 *     sources:            string[], ← cited report passages
 *     followUpSuggestions: string[], ← suggested next questions
 *     locale:             string,   ← resolved response language
 *     toolUsed:           string|null, ← which DB tool was called (if any)
 *     chunks:             number    ← how many vector chunks were retrieved
 *   }
 * }
 * @returns {400} Missing or invalid question
 * @returns {503} Ollama LLM is unavailable
 *
 * Example:
 *   POST /api/rag/query
 *   { "question": "Which branch had the highest loss last week?", "period": "weekly", "lang": "en" }
 *
 * Example (Arabic):
 *   POST /api/rag/query
 *   { "question": "ما هي أداء الفرع 221؟", "lang": "ar" }
 */
router.post('/query', asyncHandler(async (req, res) => {
  const { question, lang, period, documentId, history } = req.body

  // ── Input validation ──────────────────────────────────────────────────────
  if (!question || typeof question !== 'string' || question.trim().length === 0) {
    return res.status(400).json({
      success: false,
      error:   'question is required and must be a non-empty string',
    })
  }

  // Cap question length to prevent prompt injection and LLM overload
  if (question.length > 2000) {
    return res.status(400).json({
      success: false,
      error:   'question must be 2000 characters or fewer',
    })
  }

  // Validate history format if provided
  if (history && !Array.isArray(history)) {
    return res.status(400).json({
      success: false,
      error:   'history must be an array of { role, content } objects',
    })
  }

  // Validate and sanitise period
  const validPeriods = ['daily', 'weekly', 'monthly']
  const resolvedPeriod = validPeriods.includes(period) ? period : 'daily'

  // Resolve locale from body → query param → header → env → 'en'
  const resolvedLocale = lang || resolveLocale(req)

  // Sanitise documentId — must be positive integer if provided
  const docId = documentId ? parseInt(documentId, 10) : undefined
  if (documentId && (!docId || docId <= 0)) {
    return res.status(400).json({
      success: false,
      error:   'documentId must be a positive integer',
    })
  }

  // ── Delegate to RAG service ────────────────────────────────────────────────
  console.log(`[RAGRoute] Query — locale=${resolvedLocale} period=${resolvedPeriod} q="${question.slice(0, 60)}..."`)

  const result = await query({
    question:   question.trim(),
    locale:     resolvedLocale,
    period:     resolvedPeriod,
    documentId: docId,
    history:    history || [],
  })

  // If the RAG service itself detected an error (e.g. Ollama down), signal it
  if (result.error && result.confidence === 'low') {
    return res.status(503).json({
      success: false,
      error:   result.answer,   // answer contains the user-friendly error message
      data:    result,
    })
  }

  res.json({ success: true, data: result })
}))

// ---------------------------------------------------------------------------
// POST /api/rag/embed/:docId — Embed a specific document
// ---------------------------------------------------------------------------

/**
 * @route   POST /api/rag/embed/:docId
 * @desc    Triggers the embedding pipeline for a specific ReportDocument.
 *          Converts all associated DispatchTransactions into text chunks,
 *          generates pgvector embeddings, and marks the document as embedded.
 *
 *          This is called automatically after every successful PDF/CSV upload
 *          (via ingest route). This endpoint allows manual re-embedding
 *          if the embedding model changes or if auto-embedding failed.
 *
 * @access  Admin only
 *
 * @param   {number} docId - ReportDocument ID to embed
 *
 * @returns {200} { success: true, data: { embedded, failed, documentId } }
 * @returns {400} Invalid document ID
 * @returns {500} Embedding pipeline error
 *
 * Example:
 *   POST /api/rag/embed/3
 */
router.post('/embed/:docId', asyncHandler(async (req, res) => {
  // Validate document ID
  const docId = parseInt(req.params.docId, 10)
  if (!docId || docId <= 0) {
    return res.status(400).json({ success: false, error: 'Invalid document ID' })
  }

  console.log(`[RAGRoute] Manual embed triggered for document ${docId}`)

  // Run embedding pipeline — may take 1–5 minutes depending on report size
  const result = await embedDocument(docId)

  res.json({
    success: true,
    data:    {
      documentId: docId,
      embedded:   result.embedded,
      failed:     result.failed,
      message:    `Embedded ${result.embedded} chunks, ${result.failed} failed`,
    },
  })
}))

// ---------------------------------------------------------------------------
// POST /api/rag/embed/all — Embed all pending documents
// ---------------------------------------------------------------------------

/**
 * @route   POST /api/rag/embed/all
 * @desc    Finds all ReportDocuments with embedded=false and runs the
 *          embedding pipeline on each one sequentially.
 *
 *          Use this for:
 *            - Initial backfill after deploying Phase 5
 *            - Recovery after Ollama was down during ingestion
 *            - Re-embedding after changing the embedding model
 *
 *          WARNING: This can take a long time for many documents.
 *          Consider running it as a background job in production.
 *
 * @access  Admin only
 *
 * @returns {200} { success: true, data: { total, embedded, failed } }
 *
 * Example:
 *   POST /api/rag/embed/all
 */
router.post('/embed/all', asyncHandler(async (req, res) => {
  console.log('[RAGRoute] Embedding all pending documents...')

  const result = await embedAllPending()

  res.json({
    success: true,
    data:    {
      total:    result.total,
      embedded: result.embedded,
      failed:   result.failed,
      message:  `Processed ${result.total} documents — ${result.embedded} chunks embedded, ${result.failed} failed`,
    },
  })
}))

// ---------------------------------------------------------------------------
// GET /api/rag/tools — List available agent tools
// ---------------------------------------------------------------------------

/**
 * @route   GET /api/rag/tools
 * @desc    Returns the list of analytics tools available to the RAG agent.
 *          Useful for frontend introspection (e.g. showing users what the
 *          AI can look up directly) and for debugging tool registration.
 *
 * @access  All authenticated roles
 *
 * @returns {200} {
 *   success: true,
 *   data: {
 *     tools: [{ name, description, parameters }],
 *     count: number
 *   }
 * }
 *
 * Example:
 *   GET /api/rag/tools
 */
router.get('/tools', (req, res) => {
  // Return tool metadata without the execute function (not serialisable)
  const tools = TOOLS.map(t => ({
    name:        t.name,
    description: t.description,
    parameters:  t.parameters,
  }))

  res.json({ success: true, data: { tools, count: tools.length } })
})

// ---------------------------------------------------------------------------
// GET /api/rag/status — Ollama availability check
// ---------------------------------------------------------------------------

/**
 * @route   GET /api/rag/status
 * @desc    Checks whether Ollama is running and whether the required models
 *          (llama3 + nomic-embed-text) are pulled and ready.
 *
 *          Returns 503 if the LLM is not available so the frontend can
 *          show a "AI unavailable" message instead of letting the user
 *          submit questions that will time out.
 *
 * @access  All authenticated roles
 *
 * @returns {200} { success: true, data: { llm: bool, embedding: bool, model: string } }
 * @returns {503} Ollama is unreachable
 *
 * Example:
 *   GET /api/rag/status
 *   → { "success": true, "data": { "llm": true, "embedding": true, "model": "llama3" } }
 */
router.get('/status', asyncHandler(async (req, res) => {
  const status = await checkOllamaHealth()

  // Return 503 if the LLM itself is unavailable (embedding is a lower priority)
  const statusCode = status.llm ? 200 : 503

  res.status(statusCode).json({
    success: status.llm,
    data:    status,
    message: status.llm
      ? 'AI services are ready'
      : `LLM model "${status.model}" is not available. Run: docker exec disp_ollama ollama pull ${status.model}`,
  })
}))

module.exports = router
