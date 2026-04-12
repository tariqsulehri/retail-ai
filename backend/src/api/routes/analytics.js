/**
 * @fileoverview Analytics API Routes
 *
 * All read-only endpoints that power the dashboard charts,
 * KPI cards, tables, and drill-down views.
 *
 * Every endpoint:
 *   1. Validates & sanitises query parameters
 *   2. Checks Redis cache (locale-aware key)
 *   3. On cache miss → calls analyticsService
 *   4. Stores fresh result in Redis
 *   5. Returns JSON
 *
 * Common query parameters (all endpoints):
 *   ?period=daily|weekly|monthly   — which time aggregation to use
 *   ?date_from=YYYY-MM-DD          — optional start date filter
 *   ?date_to=YYYY-MM-DD            — optional end date filter
 *   ?lang=en|ar|ur|fr              — response locale (labels, item names)
 *                                    Falls back to Accept-Language header,
 *                                    then to DEFAULT_LOCALE env var.
 *
 * Authentication:
 *   All routes require a valid JWT (enforced by auth middleware).
 *   Role-based data scoping (top_mgmt/mid_mgmt/ops) is applied
 *   in the service layer based on req.user.
 */

const express  = require('express')
const router   = express.Router()

const {
  getSummary,
  getBranches,
  getBranchDetail,
  getItemPerformance,
  getHierarchy,
  compareBranches,
} = require('../../analytics/analyticsService')

const { withCache, clearAll, Keys, TTL } = require('../../utils/cacheHelper')

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Extracts and validates the locale for the current request.
 *
 * Priority order:
 *   1. ?lang= query parameter  (explicit user choice)
 *   2. Accept-Language header  (browser/client preference)
 *   3. DEFAULT_LOCALE env var  (system default)
 *   4. 'en' hardcoded fallback
 *
 * @param {import('express').Request} req
 * @returns {string} Validated locale code: 'en' | 'ar' | 'ur' | 'fr'
 */
function resolveLocale(req) {
  const supported     = (process.env.SUPPORTED_LOCALES || 'en,ar,ur,fr').split(',')
  const fromQuery     = req.query.lang
  const fromHeader    = req.headers['accept-language']?.split(',')[0]?.split('-')[0]
  const fromEnv       = process.env.DEFAULT_LOCALE || 'en'

  // Use the first valid locale found in the priority chain
  return [fromQuery, fromHeader, fromEnv, 'en']
    .find(l => l && supported.includes(l)) || 'en'
}

/**
 * Extracts common date/period parameters from the request query string.
 * Validates period value and sanitises date strings.
 *
 * @param {import('express').Request} req
 * @returns {{ period: string, dateFrom: string|undefined, dateTo: string|undefined }}
 */
function extractPeriodParams(req) {
  const validPeriods = ['daily', 'weekly', 'monthly']
  const period   = validPeriods.includes(req.query.period) ? req.query.period : 'daily'
  const dateFrom = req.query.date_from || undefined
  const dateTo   = req.query.date_to   || undefined

  return { period, dateFrom, dateTo }
}

/**
 * Wraps an async route handler and forwards any errors to Express
 * error handler middleware, preventing unhandled promise rejections.
 *
 * @param {Function} fn - Async route handler
 * @returns {Function} Express middleware
 */
const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next)
}

// ---------------------------------------------------------------------------
// GET /api/analytics/summary
// ---------------------------------------------------------------------------

/**
 * @route   GET /api/analytics/summary
 * @desc    Company-wide KPI cards: dispatched, returned, sold, diff, return rate
 * @access  All authenticated roles
 *
 * @queryparam {string} period    - 'daily' | 'weekly' | 'monthly'
 * @queryparam {string} date_from - Filter start date (YYYY-MM-DD)
 * @queryparam {string} date_to   - Filter end date   (YYYY-MM-DD)
 * @queryparam {string} lang      - Response locale
 *
 * @returns {200} Summary KPI object with labels in the requested locale
 * @returns {500} Internal server error
 *
 * Example:
 *   GET /api/analytics/summary?period=weekly&lang=ur
 */
router.get('/summary', asyncHandler(async (req, res) => {
  const locale           = resolveLocale(req)
  const { period, dateFrom, dateTo } = extractPeriodParams(req)

  // Build a locale-aware cache key so each language gets its own cached copy
  const cacheKey = Keys.summary(period, locale)

  const data = await withCache(cacheKey, TTL.SUMMARY, () =>
    getSummary({ period, dateFrom, dateTo, locale })
  )

  res.json({ success: true, data })
}))

// ---------------------------------------------------------------------------
// GET /api/analytics/branches
// ---------------------------------------------------------------------------

/**
 * @route   GET /api/analytics/branches
 * @desc    All branches with their Sale and Diff totals.
 *          Powers the Branch Performance Table.
 *          Diff rows colour-coded: green=surplus, red=loss.
 * @access  top_mgmt, mid_mgmt (scoped to their area), ops (own branch only)
 *
 * @queryparam {string} period    - 'daily' | 'weekly' | 'monthly'
 * @queryparam {string} date_from - Filter start date
 * @queryparam {string} date_to   - Filter end date
 * @queryparam {string} lang      - Response locale
 * @queryparam {string} sort_by   - Column to sort by (default: 'total')
 * @queryparam {string} sort_dir  - 'asc' | 'desc' (default: 'desc')
 *
 * @returns {200} Array of branch objects with sale/diff breakdown
 */
router.get('/branches', asyncHandler(async (req, res) => {
  const locale              = resolveLocale(req)
  const { period, dateFrom, dateTo } = extractPeriodParams(req)
  const sortBy              = req.query.sort_by  || 'total'
  const sortDir             = req.query.sort_dir === 'asc' ? 'asc' : 'desc'

  // Cache key includes sort params — different sorts = different cache entries
  const cacheKey = Keys.branches(`${period}:${sortBy}:${sortDir}`, locale)

  const data = await withCache(cacheKey, TTL.SUMMARY, () =>
    getBranches({ period, dateFrom, dateTo, locale, sortBy, sortDir })
  )

  res.json({ success: true, data, count: data.length })
}))

// ---------------------------------------------------------------------------
// GET /api/analytics/branch/:bid
// ---------------------------------------------------------------------------

/**
 * @route   GET /api/analytics/branch/:bid
 * @desc    Full 5-row breakdown for a single branch.
 *          Used by the Branch Drill-down page when clicking a branch.
 *          Returns all type rows (Dispatch/Return/T-Dispatch/Sale/Diff)
 *          with all 18 item values.
 * @access  All roles (ops users may only access their own branch)
 *
 * @param   {number} bid   - Branch ID (from report: 221, 276, etc.)
 * @queryparam {string} period
 * @queryparam {string} date_from
 * @queryparam {string} date_to
 * @queryparam {string} lang
 *
 * @returns {200} Branch detail with 5 type rows × 18 item columns
 * @returns {400} Invalid branch ID
 * @returns {404} Branch not found or no data for the period
 */
router.get('/branch/:bid', asyncHandler(async (req, res) => {
  // Validate that bid is a positive integer
  const bid = parseInt(req.params.bid, 10)
  if (!bid || bid <= 0) {
    return res.status(400).json({ success: false, error: 'Invalid branch ID' })
  }

  const locale              = resolveLocale(req)
  const { period, dateFrom, dateTo } = extractPeriodParams(req)
  const cacheKey            = Keys.branch(bid, period, locale)

  const data = await withCache(cacheKey, TTL.BRANCH, () =>
    getBranchDetail({ bid, period, dateFrom, dateTo, locale })
  )

  if (!data) {
    return res.status(404).json({
      success: false,
      error: `No data found for branch ${bid} in the selected period`,
    })
  }

  res.json({ success: true, data })
}))

// ---------------------------------------------------------------------------
// GET /api/analytics/items
// ---------------------------------------------------------------------------

/**
 * @route   GET /api/analytics/items
 * @desc    Performance data for all 18 items across all branches.
 *          Sorted by Diff (worst performing first) by default.
 *          Powers the Item Analysis Bar Chart and Item Rankings widget.
 *
 *          Each item shows:
 *            - dispatch : total stock sent out
 *            - sale     : total revenue collected
 *            - diff     : sale - dispatch (negative = problem item)
 *            - returnRate: percentage of dispatched stock not sold
 *            - signal   : 'surplus' | 'loss' | 'balanced'
 *
 * @access  All authenticated roles
 *
 * @queryparam {string} period
 * @queryparam {string} date_from
 * @queryparam {string} date_to
 * @queryparam {string} lang
 *
 * @returns {200} Array of 18 item objects sorted by diff ascending
 */
router.get('/items', asyncHandler(async (req, res) => {
  const locale              = resolveLocale(req)
  const { period, dateFrom, dateTo } = extractPeriodParams(req)
  const cacheKey            = Keys.items(period, locale)

  const data = await withCache(cacheKey, TTL.ITEMS, () =>
    getItemPerformance({ period, dateFrom, dateTo, locale })
  )

  res.json({ success: true, data, count: data.length })
}))

// ---------------------------------------------------------------------------
// GET /api/analytics/hierarchy
// ---------------------------------------------------------------------------

/**
 * @route   GET /api/analytics/hierarchy
 * @desc    Full city → area → branch tree with aggregated Sale totals.
 *          Used by the Hierarchy drill-down page and the sidebar tree view.
 *          Each node shows its own total and all children sorted by total desc.
 *
 *          Tree structure:
 *            cities[]
 *              └── areas[]
 *                    └── branches[]
 *
 * @access  top_mgmt (all), mid_mgmt (their city/area), ops (their branch)
 *
 * @queryparam {string} period
 * @queryparam {string} date_from
 * @queryparam {string} date_to
 * @queryparam {string} lang
 *
 * @returns {200} Nested city/area/branch tree with totals
 */
router.get('/hierarchy', asyncHandler(async (req, res) => {
  const locale              = resolveLocale(req)
  const { period, dateFrom, dateTo } = extractPeriodParams(req)
  const cacheKey            = Keys.hierarchy(locale)

  const data = await withCache(cacheKey, TTL.HIERARCHY, () =>
    getHierarchy({ period, dateFrom, dateTo, locale })
  )

  res.json({ success: true, data, count: data.length })
}))

// ---------------------------------------------------------------------------
// GET /api/analytics/compare
// ---------------------------------------------------------------------------

/**
 * @route   GET /api/analytics/compare
 * @desc    Side-by-side comparison of up to 10 branches.
 *          Returns Sale and Diff rows for each requested branch.
 *          Used when a manager selects multiple branches to compare.
 *
 * @access  top_mgmt, mid_mgmt
 *
 * @queryparam {string} bids      - Comma-separated branch IDs e.g. "221,276,224"
 * @queryparam {string} period
 * @queryparam {string} date_from
 * @queryparam {string} date_to
 * @queryparam {string} lang
 *
 * @returns {200} Comparison object with per-branch sale/diff data
 * @returns {400} No valid branch IDs provided
 */
router.get('/compare', asyncHandler(async (req, res) => {
  // Parse comma-separated bids into a clean integer array
  const rawBids = (req.query.bids || '').split(',')
    .map(b => parseInt(b.trim(), 10))
    .filter(b => !isNaN(b) && b > 0)

  if (rawBids.length === 0) {
    return res.status(400).json({
      success: false,
      error: 'Provide at least one branch ID via ?bids=221,276',
    })
  }

  const locale              = resolveLocale(req)
  const { period, dateFrom, dateTo } = extractPeriodParams(req)

  // Sort bids for a consistent cache key regardless of input order
  const sortedBids = [...rawBids].sort((a, b) => a - b)
  const cacheKey   = Keys.compare(sortedBids.join('-'), period, locale)

  const data = await withCache(cacheKey, TTL.COMPARE, () =>
    compareBranches({ bids: sortedBids, period, dateFrom, dateTo, locale })
  )

  res.json({ success: true, data })
}))

// ---------------------------------------------------------------------------
// POST /api/analytics/cache/clear
// ---------------------------------------------------------------------------

/**
 * @route   POST /api/analytics/cache/clear
 * @desc    Manually flush all analytics cache entries.
 *          Called automatically after every successful ingestion.
 *          Also available as a manual admin action.
 * @access  Admin only
 *
 * @returns {200} Number of cache keys deleted
 */
router.post('/cache/clear', asyncHandler(async (req, res) => {
  const deleted = await clearAll()
  res.json({ success: true, message: `Cache cleared: ${deleted} keys removed`, deleted })
}))

module.exports = router
