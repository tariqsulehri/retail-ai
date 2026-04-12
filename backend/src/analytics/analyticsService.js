/**
 * @fileoverview Analytics Service — Core Business Logic
 *
 * All database queries for the analytics API live here.
 * Routes call this service; the service talks to Prisma.
 *
 * PERIOD ROUTING STRATEGY (zero duplication):
 * ─────────────────────────────────────────────
 *   period=daily   → dispatch_transactions (raw fact table)
 *   period=weekly  → weekly_branch_summary  (materialized view)
 *   period=monthly → monthly_branch_summary (materialized view)
 *
 * The same data is never stored twice. Weekly/monthly numbers
 * are always computed from daily rows via PostgreSQL materialized
 * views. This function routes each query to the right source.
 *
 * TYPE IDs (from the Disp Sale report):
 *   1 = Dispatch    — stock sent to branch
 *   2 = Return      — stock returned (negative values)
 *   3 = T-Dispatch  — net dispatch (Dispatch + Return)
 *   4 = Sale        — actual revenue collected
 *   5 = Diff        — Sale minus T-Dispatch (KEY performance signal)
 *                     Positive = sold more than dispatched (surplus)
 *                     Negative = stock went out but revenue didn't (loss)
 *
 * I18N:
 *   Every query accepts a `locale` param.
 *   Labels (type names, item names) are resolved from the
 *   items_master.name_i18n JSONB column and i18n_strings table.
 */

const { PrismaClient } = require('@prisma/client')
const prisma           = new PrismaClient()

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** All 18 product item codes in their original report column order */
const ITEM_CODES = [
  'sweets', 'biscuits', 'bread',   'rusk',    'pizza',
  'cross',  'kitchen',  'dg',      'fc',      'dc',
  'nimko',  'ic_cream', 'milk',    'bvit',    'ferozen',
  'ghee',   'csd',      'wh',
]

/**
 * Maps type_id (1–5) to its English label.
 * Multilingual labels are looked up separately from i18n_strings.
 */
const TYPE_LABELS = {
  1: 'Dispatch',
  2: 'Return',
  3: 'T-Dispatch',
  4: 'Sale',
  5: 'Diff',
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Fetches all i18n labels for a given locale from the database.
 * Returns a flat key→value map for easy label lookup.
 *
 * Result is not cached here — the route layer handles caching.
 *
 * @param {string} locale - e.g. 'en', 'ar', 'ur', 'fr'
 * @returns {Promise<Object>} e.g. { 'type_dispatch': 'Dispatch', 'kpi_sold': 'Total Sold', ... }
 */
async function getI18nLabels(locale) {
  const rows = await prisma.i18nString.findMany({
    where:  { locale },
    select: { key: true, value: true },
  })

  // Convert array to flat map: [{ key:'type_dispatch', value:'Dispatch' }] → { type_dispatch: 'Dispatch' }
  return rows.reduce((acc, row) => {
    acc[row.key] = row.value
    return acc
  }, {})
}

/**
 * Resolves the localised name for a given type_id.
 * Falls back to English label if the locale key is not found.
 *
 * @param {number} typeId  - 1 through 5
 * @param {Object} labels  - i18n label map from getI18nLabels()
 * @returns {string} Localised type name
 */
function resolveTypeName(typeId, labels) {
  const keyMap = {
    1: 'type_dispatch',
    2: 'type_return',
    3: 'type_tdispatch',
    4: 'type_sale',
    5: 'type_diff',
  }
  return labels[keyMap[typeId]] || TYPE_LABELS[typeId] || `Type ${typeId}`
}

/**
 * Fetches all item masters with their localised names.
 * Returns a map: item_code → localised name.
 *
 * @param {string} locale - e.g. 'en', 'ar', 'ur', 'fr'
 * @returns {Promise<Object>} e.g. { SWEETS: 'مٹھائی', BISCUITS: 'بسکٹ', ... }
 */
async function getItemNames(locale) {
  const items = await prisma.itemMaster.findMany({
    where:   { isActive: true },
    orderBy: { columnOrder: 'asc' },
    select:  { code: true, nameI18n: true },
  })

  // Extract the localised name for the requested locale
  // Fall back to English if the locale key is missing from JSONB
  return items.reduce((acc, item) => {
    const i18n = item.nameI18n || {}
    acc[item.code] = i18n[locale] || i18n['en'] || item.code
    return acc
  }, {})
}

/**
 * Determines which Prisma model/table to query based on the period type.
 * This is the central routing function that enforces zero duplication.
 *
 * daily   → raw dispatch_transactions rows joined to report_periods
 * weekly  → weekly_branch_summary materialized view (raw SQL)
 * monthly → monthly_branch_summary materialized view (raw SQL)
 *
 * @param {string} period - 'daily' | 'weekly' | 'monthly'
 * @returns {'daily'|'weekly'|'monthly'} Validated period string
 */
function validatePeriod(period) {
  const valid = ['daily', 'weekly', 'monthly']
  return valid.includes(period) ? period : 'daily'
}

/**
 * Builds an SQL WHERE clause fragment for date filtering.
 * Materialized views use `week_start` / `month_start` columns;
 * the raw table uses `report_periods.period_date`.
 *
 * @param {string} period      - 'daily' | 'weekly' | 'monthly'
 * @param {string} [dateFrom]  - ISO date string, optional
 * @param {string} [dateTo]    - ISO date string, optional
 * @returns {{ where: string, params: Array }} Parameterised fragment
 */
function buildDateFilter(period, dateFrom, dateTo) {
  // We use raw SQL for materialized view queries so build params array
  const conditions = []
  const params     = []
  let   paramIdx   = 1

  // Choose the correct date column based on source table
  const dateCol = period === 'weekly'  ? 'week_start'
                : period === 'monthly' ? 'month_start'
                :                        'rp.period_date'

  if (dateFrom) {
    conditions.push(`${dateCol} >= $${paramIdx++}`)
    params.push(new Date(dateFrom))
  }
  if (dateTo) {
    conditions.push(`${dateCol} <= $${paramIdx++}`)
    params.push(new Date(dateTo))
  }

  return {
    where:  conditions.length ? 'AND ' + conditions.join(' AND ') : '',
    params,
  }
}

/**
 * Extracts all 18 item values from a transaction row into a clean object.
 * Numbers are coerced to JS floats for consistent JSON serialisation.
 *
 * @param {Object} row - Prisma or raw SQL result row
 * @returns {Object} { sweets: 2047, biscuits: 384, ... }
 */
function extractItems(row) {
  return ITEM_CODES.reduce((acc, code) => {
    // Handle both camelCase (Prisma) and snake_case (raw SQL)
    const val = row[code] ?? row[code.replace('_', '')] ?? 0
    acc[code] = parseFloat(val) || 0
    return acc
  }, {})
}

/**
 * Calculates the Diff status label based on the total diff value.
 * Used to colour-code rows in the dashboard table and heatmap.
 *
 * @param {number} diffTotal - The TOTAL column value for a Diff row
 * @param {Object} labels    - i18n label map
 * @returns {'surplus'|'loss'|'balanced'} Status key
 */
function getDiffStatus(diffTotal, labels) {
  if (diffTotal > 0)  return labels['status_positive'] || 'Surplus'
  if (diffTotal < 0)  return labels['status_negative'] || 'Loss'
  return labels['status_neutral'] || 'Balanced'
}

// ---------------------------------------------------------------------------
// Public service methods
// ---------------------------------------------------------------------------

/**
 * GET /api/analytics/summary
 *
 * Returns company-wide KPI aggregates across ALL branches.
 * These are the numbers shown in the top KPI cards on the dashboard.
 *
 * Calculated metrics:
 *   - totalDispatched : sum of all Dispatch rows (type_id=1) TOTAL column
 *   - totalReturned   : sum of all Return rows   (type_id=2) TOTAL column (negative)
 *   - totalSold       : sum of all Sale rows      (type_id=4) TOTAL column
 *   - totalDiff       : sum of all Diff rows      (type_id=5) TOTAL column
 *   - returnRate      : |totalReturned| / totalDispatched * 100  (percentage)
 *   - branchCount     : number of unique branches in the period
 *   - topBranch       : branch with highest Sale total
 *   - worstBranch     : branch with most negative Diff total
 *
 * @param {Object} opts
 * @param {string} opts.period    - 'daily' | 'weekly' | 'monthly'
 * @param {string} [opts.dateFrom]
 * @param {string} [opts.dateTo]
 * @param {string} opts.locale    - 'en' | 'ar' | 'ur' | 'fr'
 * @returns {Promise<Object>} Summary KPI object
 */
async function getSummary({ period = 'daily', dateFrom, dateTo, locale = 'en' }) {
  const p      = validatePeriod(period)
  const labels = await getI18nLabels(locale)

  // ── Query dispatched, returned, sold, diff totals from the correct source ──
  let rows

  if (p === 'daily') {
    // Raw table — join to report_periods to filter by date
    rows = await prisma.dispatchTransaction.groupBy({
      by:     ['typeId'],
      where: {
        ...(dateFrom || dateTo ? {
          period: {
            periodDate: {
              ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
              ...(dateTo   ? { lte: new Date(dateTo)   } : {}),
            },
          },
        } : {}),
      },
      _sum: { total: true, htotal: true },
    })
  } else {
    // Materialized view — raw SQL (Prisma doesn't model views natively)
    const viewName  = p === 'weekly' ? 'weekly_branch_summary' : 'monthly_branch_summary'
    const dateCol   = p === 'weekly' ? 'week_start'            : 'month_start'
    const dateWhere = dateFrom ? `AND ${dateCol} >= '${dateFrom}'` : ''
    const dateWhere2 = dateTo  ? `AND ${dateCol} <= '${dateTo}'`  : ''

    rows = await prisma.$queryRawUnsafe(`
      SELECT type_id AS "typeId",
             SUM(total)  AS total,
             SUM(htotal) AS htotal
      FROM   ${viewName}
      WHERE  1=1 ${dateWhere} ${dateWhere2}
      GROUP  BY type_id
    `)
  }

  // ── Map result rows by type_id for easy lookup ──
  const byType = {}
  for (const row of rows) {
    byType[Number(row.typeId)] = {
      total:  parseFloat(row._sum?.total ?? row.total)  || 0,
      htotal: parseFloat(row._sum?.htotal ?? row.htotal) || 0,
    }
  }

  const dispatched = byType[1]?.total || 0  // type_id 1 = Dispatch
  const returned   = byType[2]?.total || 0  // type_id 2 = Return  (negative number)
  const sold       = byType[4]?.total || 0  // type_id 4 = Sale
  const diff       = byType[5]?.total || 0  // type_id 5 = Diff

  // Return rate: what percentage of dispatched stock came back unsold
  const returnRate = dispatched !== 0
    ? +((Math.abs(returned) / dispatched) * 100).toFixed(2)
    : 0

  // ── Find top and worst performing branches ──
  const [topBranch, worstBranch] = await Promise.all([
    getBranchRanking({ period: p, dateFrom, dateTo, limit: 1, orderBy: 'sale',  dir: 'desc' }),
    getBranchRanking({ period: p, dateFrom, dateTo, limit: 1, orderBy: 'diff',  dir: 'asc'  }),
  ])

  // ── Count unique active branches in this period ──
  const branchCount = await getActiveBranchCount(p, dateFrom, dateTo)

  return {
    period,
    locale,
    labels: {
      dispatched:  labels['kpi_dispatched']  || 'Total Dispatched',
      returned:    labels['kpi_returned']    || 'Total Returned',
      sold:        labels['kpi_sold']        || 'Total Sold',
      diff:        labels['kpi_diff']        || 'Net Difference',
      returnRate:  labels['kpi_return_rate'] || 'Return Rate',
    },
    kpis: {
      totalDispatched: dispatched,
      totalReturned:   returned,
      totalSold:       sold,
      totalDiff:       diff,
      returnRate,
      branchCount,
    },
    highlights: {
      // Branch with the highest total sales
      topBranch:   topBranch[0]   || null,
      // Branch with the most negative diff (biggest loss)
      worstBranch: worstBranch[0] || null,
    },
  }
}

// ---------------------------------------------------------------------------

/**
 * GET /api/analytics/branches
 *
 * Returns a list of ALL branches with their aggregated totals for the period.
 * Each branch has one row per type_id (1–5), but the list view shows only
 * the Sale (type_id=4) and Diff (type_id=5) totals for ranking purposes.
 *
 * Used by the Branch Performance Table on the dashboard.
 * Red rows: branches where Diff total < 0 (loss)
 * Green rows: branches where Diff total > 0 (surplus)
 *
 * @param {Object} opts
 * @param {string} opts.period    - 'daily' | 'weekly' | 'monthly'
 * @param {string} [opts.dateFrom]
 * @param {string} [opts.dateTo]
 * @param {string} opts.locale    - 'en' | 'ar' | 'ur' | 'fr'
 * @param {string} [opts.sortBy]  - Column to sort by (default: 'total')
 * @param {string} [opts.sortDir] - 'asc' | 'desc' (default: 'desc')
 * @returns {Promise<Array>} Array of branch summary objects
 */
async function getBranches({ period = 'daily', dateFrom, dateTo, locale = 'en', sortBy = 'total', sortDir = 'desc' }) {
  const p        = validatePeriod(period)
  const labels   = await getI18nLabels(locale)
  const itemNames = await getItemNames(locale)

  // ── Fetch sale (type_id=4) and diff (type_id=5) rows for all branches ──
  let saleRows, diffRows

  if (p === 'daily') {
    // Raw fact table — Prisma query
    const baseWhere = {
      ...(dateFrom || dateTo ? {
        period: {
          periodDate: {
            ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
            ...(dateTo   ? { lte: new Date(dateTo)   } : {}),
          },
        },
      } : {}),
    }

    // Fetch sale rows and diff rows in parallel for efficiency
    ;[saleRows, diffRows] = await Promise.all([
      prisma.dispatchTransaction.findMany({
        where:   { ...baseWhere, typeId: 4 },
        include: { branch: { include: { area: { include: { city: true } } } } },
        orderBy: { total: sortDir === 'asc' ? 'asc' : 'desc' },
      }),
      prisma.dispatchTransaction.findMany({
        where:   { ...baseWhere, typeId: 5 },
        include: { branch: true },
      }),
    ])
  } else {
    // Materialized view — raw SQL
    const viewName   = p === 'weekly' ? 'weekly_branch_summary' : 'monthly_branch_summary'
    const dateCol    = p === 'weekly' ? 'week_start' : 'month_start'
    const dateFilter = [
      dateFrom ? `AND ${dateCol} >= '${dateFrom}'` : '',
      dateTo   ? `AND ${dateCol} <= '${dateTo}'`   : '',
    ].join(' ')

    ;[saleRows, diffRows] = await Promise.all([
      prisma.$queryRawUnsafe(`
        SELECT * FROM ${viewName}
        WHERE  type_id = 4 ${dateFilter}
        ORDER  BY total ${sortDir === 'asc' ? 'ASC' : 'DESC'}
      `),
      prisma.$queryRawUnsafe(`
        SELECT * FROM ${viewName}
        WHERE  type_id = 5 ${dateFilter}
      `),
    ])
  }

  // ── Index diff rows by bid for O(1) lookup ──
  const diffByBid = {}
  for (const row of diffRows) {
    diffByBid[Number(row.bid)] = row
  }

  // ── Shape final branch list ──
  return saleRows.map((saleRow) => {
    const bid     = Number(saleRow.bid)
    const diffRow = diffByBid[bid] || {}

    // Extract sale values for all 18 items
    const saleItems = extractItems(saleRow)

    // Extract diff values — these determine the colour coding in the table
    const diffItems = extractItems(diffRow)
    const diffTotal = parseFloat(diffRow.total) || 0

    return {
      bid,
      branchName: saleRow.branch?.name || saleRow.branch_name || `Branch ${bid}`,
      area:       saleRow.branch?.area?.name       || saleRow.area_name  || null,
      city:       saleRow.branch?.area?.city?.name || saleRow.city_name  || null,

      // Sale totals — revenue collected
      sale: {
        items: saleItems,
        htotal: parseFloat(saleRow.htotal) || 0,
        total:  parseFloat(saleRow.total)  || 0,
      },

      // Diff totals — the KEY business metric
      diff: {
        items:  diffItems,
        htotal: parseFloat(diffRow.htotal) || 0,
        total:  diffTotal,
        // Visual status for row colour coding
        status: getDiffStatus(diffTotal, labels),
      },

      // Pre-resolved item names for the current locale
      itemNames,
    }
  })
}

// ---------------------------------------------------------------------------

/**
 * GET /api/analytics/branch/:bid
 *
 * Returns the full 5-row breakdown for a single branch.
 * This is the most granular view: all 5 type rows × all 18 item columns.
 *
 * Used by the Branch Drill-down page when a user clicks a branch row.
 *
 * @param {Object} opts
 * @param {number} opts.bid       - Branch ID
 * @param {string} opts.period    - 'daily' | 'weekly' | 'monthly'
 * @param {string} [opts.dateFrom]
 * @param {string} [opts.dateTo]
 * @param {string} opts.locale    - 'en' | 'ar' | 'ur' | 'fr'
 * @returns {Promise<Object>} Full branch breakdown with all 5 type rows
 */
async function getBranchDetail({ bid, period = 'daily', dateFrom, dateTo, locale = 'en' }) {
  const p         = validatePeriod(period)
  const labels    = await getI18nLabels(locale)
  const itemNames = await getItemNames(locale)

  let rows

  if (p === 'daily') {
    // Raw fact table — all 5 type rows for this branch
    rows = await prisma.dispatchTransaction.findMany({
      where: {
        bid: Number(bid),
        ...(dateFrom || dateTo ? {
          period: {
            periodDate: {
              ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
              ...(dateTo   ? { lte: new Date(dateTo)   } : {}),
            },
          },
        } : {}),
      },
      orderBy: { typeId: 'asc' },   // ensure rows are in order: 1,2,3,4,5
      include: {
        period: true,                // include period date for display
        source: { select: { name: true, sourceType: true } },
      },
    })
  } else {
    // Materialized view — aggregated over the selected period
    const viewName   = p === 'weekly' ? 'weekly_branch_summary' : 'monthly_branch_summary'
    const dateCol    = p === 'weekly' ? 'week_start' : 'month_start'
    const dateFilter = [
      dateFrom ? `AND ${dateCol} >= '${dateFrom}'` : '',
      dateTo   ? `AND ${dateCol} <= '${dateTo}'`   : '',
    ].join(' ')

    rows = await prisma.$queryRawUnsafe(`
      SELECT * FROM ${viewName}
      WHERE  bid = ${Number(bid)} ${dateFilter}
      ORDER  BY type_id ASC
    `)
  }

  if (!rows || rows.length === 0) {
    return null  // caller handles 404
  }

  // ── Shape each of the 5 rows ──
  const typeRows = rows.map((row) => {
    const typeId = Number(row.typeId ?? row.type_id)
    const items  = extractItems(row)
    const total  = parseFloat(row.total)  || 0
    const htotal = parseFloat(row.htotal) || 0

    return {
      typeId,
      typeName: resolveTypeName(typeId, labels),
      items,
      htotal,
      total,
      // Only Diff rows (type_id=5) have a meaningful status
      ...(typeId === 5 ? { status: getDiffStatus(total, labels) } : {}),
    }
  })

  // ── Fetch branch meta information ──
  const branch = await prisma.branch.findUnique({
    where:   { id: Number(bid) },
    include: { area: { include: { city: true } } },
  })

  return {
    bid:      Number(bid),
    branch: {
      name: branch?.name          || `Branch ${bid}`,
      area: branch?.area?.name    || null,
      city: branch?.area?.city?.name || null,
    },
    period,
    locale,
    // The 5 type rows — this is the full picture management cares about
    rows: typeRows,
    // Pre-resolved item names for rendering table headers in the right language
    itemNames,
    itemCodes: ITEM_CODES,
  }
}

// ---------------------------------------------------------------------------

/**
 * GET /api/analytics/items
 *
 * Returns performance data for all 18 items across ALL branches.
 * Sorted by Diff total — items with the most negative diff at the top
 * indicate chronic over-dispatching or poor sales.
 *
 * Used by the Item Analysis Chart and Item Rankings widget.
 *
 * @param {Object} opts
 * @param {string} opts.period    - 'daily' | 'weekly' | 'monthly'
 * @param {string} [opts.dateFrom]
 * @param {string} [opts.dateTo]
 * @param {string} opts.locale    - 'en' | 'ar' | 'ur' | 'fr'
 * @returns {Promise<Array>} Array of 18 item performance objects, sorted by diff
 */
async function getItemPerformance({ period = 'daily', dateFrom, dateTo, locale = 'en' }) {
  const p         = validatePeriod(period)
  const itemNames = await getItemNames(locale)

  // ── Aggregate each item column across all branches, for type_id 1,4,5 ──
  // type_id 1 = Dispatch, 4 = Sale, 5 = Diff
  let dispatchTotals, saleTotals, diffTotals

  if (p === 'daily') {
    const dateWhere = (dateFrom || dateTo) ? {
      period: {
        periodDate: {
          ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
          ...(dateTo   ? { lte: new Date(dateTo)   } : {}),
        },
      },
    } : {}

    // Prisma doesn't support dynamic column aggregation
    // so we use raw SQL for the SUM of each item column
    const buildItemSums = () =>
      ITEM_CODES.map(c => `SUM("${c === 'ic_cream' ? 'ic_cream' : c}") AS "${c}"`).join(', ')

    const dateFilter = dateFrom || dateTo
      ? `AND rp.period_date ${dateFrom ? `>= '${dateFrom}'` : ''} ${dateTo ? `<= '${dateTo}'` : ''}`
      : ''

    ;[dispatchTotals, saleTotals, diffTotals] = await Promise.all([
      prisma.$queryRawUnsafe(`
        SELECT ${buildItemSums()}, SUM(total) AS total, SUM(htotal) AS htotal
        FROM   dispatch_transactions dt
        JOIN   report_periods rp ON rp.id = dt.period_id
        WHERE  dt.type_id = 1 ${dateFilter}
      `),
      prisma.$queryRawUnsafe(`
        SELECT ${buildItemSums()}, SUM(total) AS total, SUM(htotal) AS htotal
        FROM   dispatch_transactions dt
        JOIN   report_periods rp ON rp.id = dt.period_id
        WHERE  dt.type_id = 4 ${dateFilter}
      `),
      prisma.$queryRawUnsafe(`
        SELECT ${buildItemSums()}, SUM(total) AS total, SUM(htotal) AS htotal
        FROM   dispatch_transactions dt
        JOIN   report_periods rp ON rp.id = dt.period_id
        WHERE  dt.type_id = 5 ${dateFilter}
      `),
    ])
  } else {
    // Materialized view
    const viewName   = p === 'weekly' ? 'weekly_branch_summary' : 'monthly_branch_summary'
    const dateCol    = p === 'weekly' ? 'week_start' : 'month_start'
    const dateFilter = [
      dateFrom ? `AND ${dateCol} >= '${dateFrom}'` : '',
      dateTo   ? `AND ${dateCol} <= '${dateTo}'`   : '',
    ].join(' ')
    const buildItemSums = () => ITEM_CODES.map(c => `SUM(${c}) AS "${c}"`).join(', ')

    ;[dispatchTotals, saleTotals, diffTotals] = await Promise.all([
      prisma.$queryRawUnsafe(`SELECT ${buildItemSums()}, SUM(total) AS total FROM ${viewName} WHERE type_id = 1 ${dateFilter}`),
      prisma.$queryRawUnsafe(`SELECT ${buildItemSums()}, SUM(total) AS total FROM ${viewName} WHERE type_id = 4 ${dateFilter}`),
      prisma.$queryRawUnsafe(`SELECT ${buildItemSums()}, SUM(total) AS total FROM ${viewName} WHERE type_id = 5 ${dateFilter}`),
    ])
  }

  // Each query returns one aggregated row
  const dispatch = dispatchTotals[0] || {}
  const sale     = saleTotals[0]     || {}
  const diff     = diffTotals[0]     || {}

  // ── Build one object per item with all three values ──
  const items = ITEM_CODES.map((code) => {
    const dispatchVal = parseFloat(dispatch[code]) || 0
    const saleVal     = parseFloat(sale[code])     || 0
    const diffVal     = parseFloat(diff[code])     || 0

    // Return rate per item: how much of what was dispatched came back
    const itemReturnRate = dispatchVal !== 0
      ? +((Math.abs(dispatchVal - saleVal) / dispatchVal) * 100).toFixed(1)
      : 0

    return {
      code,
      name:        itemNames[code.toUpperCase()] || code,   // localised name
      dispatch:    dispatchVal,
      sale:        saleVal,
      diff:        diffVal,
      returnRate:  itemReturnRate,
      // Performance signal: positive = item sells well, negative = problem item
      signal: diffVal > 0 ? 'surplus' : diffVal < 0 ? 'loss' : 'balanced',
    }
  })

  // Sort by diff ascending — worst performing items first
  return items.sort((a, b) => a.diff - b.diff)
}

// ---------------------------------------------------------------------------

/**
 * GET /api/analytics/hierarchy
 *
 * Returns the full city → area → branch tree with aggregated Sale totals.
 * Used by the Hierarchy drill-down page and the sidebar navigation.
 *
 * The tree is built in three levels:
 *   Level 1: City   (sum of all its areas)
 *   Level 2: Area   (sum of all its branches)
 *   Level 3: Branch (individual Sale total)
 *
 * @param {Object} opts
 * @param {string} opts.period    - 'daily' | 'weekly' | 'monthly'
 * @param {string} [opts.dateFrom]
 * @param {string} [opts.dateTo]
 * @param {string} opts.locale    - 'en' | 'ar' | 'ur' | 'fr'
 * @returns {Promise<Array>} Nested city → area → branch tree
 */
async function getHierarchy({ period = 'daily', dateFrom, dateTo, locale = 'en' }) {
  const p = validatePeriod(period)

  // ── Fetch all Sale rows (type_id=4) with location data ──
  let rows

  if (p === 'daily') {
    const dateWhere = (dateFrom || dateTo) ? {
      period: {
        periodDate: {
          ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
          ...(dateTo   ? { lte: new Date(dateTo)   } : {}),
        },
      },
    } : {}

    rows = await prisma.dispatchTransaction.findMany({
      where: { typeId: 4, ...dateWhere },
      select: {
        bid:    true,
        total:  true,
        htotal: true,
        branch: {
          select: {
            id:   true,
            name: true,
            area: {
              select: {
                id:   true,
                name: true,
                city: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
    })
  } else {
    const viewName   = p === 'weekly' ? 'weekly_branch_summary' : 'monthly_branch_summary'
    const dateCol    = p === 'weekly' ? 'week_start' : 'month_start'
    const dateFilter = [
      dateFrom ? `AND ${dateCol} >= '${dateFrom}'` : '',
      dateTo   ? `AND ${dateCol} <= '${dateTo}'`   : '',
    ].join(' ')

    rows = await prisma.$queryRawUnsafe(`
      SELECT v.bid, v.branch_name, v.area_id, v.area_name, v.city_id, v.city_name,
             v.total, v.htotal
      FROM   ${viewName} v
      WHERE  v.type_id = 4 ${dateFilter}
    `)
  }

  // ── Build the nested city → area → branch tree ──
  const cityMap = {}

  for (const row of rows) {
    // Handle both Prisma (nested object) and raw SQL (flat columns) results
    const branchId   = Number(row.bid)
    const branchName = row.branch?.name       || row.branch_name || `Branch ${branchId}`
    const areaId     = row.branch?.area?.id   || Number(row.area_id)  || 0
    const areaName   = row.branch?.area?.name || row.area_name || 'Unknown Area'
    const cityId     = row.branch?.area?.city?.id   || Number(row.city_id)  || 0
    const cityName   = row.branch?.area?.city?.name || row.city_name || 'Unknown City'
    const total      = parseFloat(row.total)  || 0

    // Create city node if it doesn't exist yet
    if (!cityMap[cityId]) {
      cityMap[cityId] = { id: cityId, name: cityName, total: 0, areas: {} }
    }

    // Create area node inside city if it doesn't exist
    if (!cityMap[cityId].areas[areaId]) {
      cityMap[cityId].areas[areaId] = { id: areaId, name: areaName, total: 0, branches: [] }
    }

    // Push branch into its area
    cityMap[cityId].areas[areaId].branches.push({ id: branchId, name: branchName, total })

    // Accumulate totals upward: branch → area → city
    cityMap[cityId].areas[areaId].total += total
    cityMap[cityId].total               += total
  }

  // ── Convert nested maps to arrays for JSON serialisation ──
  return Object.values(cityMap).map((city) => ({
    ...city,
    areas: Object.values(city.areas).sort((a, b) => b.total - a.total),
  })).sort((a, b) => b.total - a.total)
}

// ---------------------------------------------------------------------------

/**
 * GET /api/analytics/compare
 *
 * Returns side-by-side Sale and Diff data for a list of branch IDs.
 * Used by the Branch Comparison view where managers compare specific branches.
 *
 * @param {Object} opts
 * @param {number[]} opts.bids    - Array of branch IDs to compare (max 10)
 * @param {string}  opts.period   - 'daily' | 'weekly' | 'monthly'
 * @param {string}  [opts.dateFrom]
 * @param {string}  [opts.dateTo]
 * @param {string}  opts.locale   - 'en' | 'ar' | 'ur' | 'fr'
 * @returns {Promise<Object>} Comparison data keyed by bid
 */
async function compareBranches({ bids = [], period = 'daily', dateFrom, dateTo, locale = 'en' }) {
  // Guard: limit to 10 branches per comparison to keep queries manageable
  const safeBids  = bids.slice(0, 10).map(Number).filter(Boolean)
  const p         = validatePeriod(period)
  const labels    = await getI18nLabels(locale)
  const itemNames = await getItemNames(locale)

  if (safeBids.length === 0) return { branches: [], itemNames, itemCodes: ITEM_CODES }

  let rows

  if (p === 'daily') {
    rows = await prisma.dispatchTransaction.findMany({
      where: {
        bid:    { in: safeBids },
        typeId: { in: [4, 5] },    // Sale and Diff only — relevant for comparison
        ...(dateFrom || dateTo ? {
          period: {
            periodDate: {
              ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
              ...(dateTo   ? { lte: new Date(dateTo)   } : {}),
            },
          },
        } : {}),
      },
      include: { branch: true },
      orderBy: [{ bid: 'asc' }, { typeId: 'asc' }],
    })
  } else {
    const viewName   = p === 'weekly' ? 'weekly_branch_summary' : 'monthly_branch_summary'
    const dateCol    = p === 'weekly' ? 'week_start' : 'month_start'
    const dateFilter = [
      dateFrom ? `AND ${dateCol} >= '${dateFrom}'` : '',
      dateTo   ? `AND ${dateCol} <= '${dateTo}'`   : '',
    ].join(' ')
    const bidList = safeBids.join(',')

    rows = await prisma.$queryRawUnsafe(`
      SELECT * FROM ${viewName}
      WHERE  bid IN (${bidList}) AND type_id IN (4, 5) ${dateFilter}
      ORDER  BY bid ASC, type_id ASC
    `)
  }

  // ── Group rows by bid ──
  const branchMap = {}

  for (const row of rows) {
    const bid    = Number(row.bid)
    const typeId = Number(row.typeId ?? row.type_id)

    if (!branchMap[bid]) {
      branchMap[bid] = {
        bid,
        name: row.branch?.name || row.branch_name || `Branch ${bid}`,
        sale: null,
        diff: null,
      }
    }

    const items = extractItems(row)
    const total = parseFloat(row.total) || 0

    if (typeId === 4) {
      // Sale row
      branchMap[bid].sale = { items, total, htotal: parseFloat(row.htotal) || 0 }
    } else if (typeId === 5) {
      // Diff row — attach status for colour coding
      branchMap[bid].diff = {
        items,
        total,
        htotal: parseFloat(row.htotal) || 0,
        status: getDiffStatus(total, labels),
      }
    }
  }

  return {
    branches:  Object.values(branchMap),
    itemNames,
    itemCodes: ITEM_CODES,
    period,
    locale,
  }
}

// ---------------------------------------------------------------------------
// Internal helper — used by getSummary
// ---------------------------------------------------------------------------

/**
 * Returns the top N branches ranked by a given metric.
 * Used internally to populate the "top branch" and "worst branch"
 * fields in the summary KPI response.
 *
 * @param {Object} opts
 * @param {string} opts.period  - 'daily' | 'weekly' | 'monthly'
 * @param {string} opts.orderBy - 'sale' | 'diff'
 * @param {string} opts.dir     - 'asc' | 'desc'
 * @param {number} opts.limit   - Number of branches to return
 * @returns {Promise<Array>}
 */
async function getBranchRanking({ period, dateFrom, dateTo, orderBy = 'sale', dir = 'desc', limit = 5 }) {
  // type_id for sale=4, diff=5
  const typeId     = orderBy === 'diff' ? 5 : 4
  const p          = validatePeriod(period)
  const sortDir    = dir === 'asc' ? 'ASC' : 'DESC'

  let rows

  if (p === 'daily') {
    const dateFilter = [
      dateFrom ? `AND rp.period_date >= '${dateFrom}'` : '',
      dateTo   ? `AND rp.period_date <= '${dateTo}'`   : '',
    ].join(' ')

    rows = await prisma.$queryRawUnsafe(`
      SELECT dt.bid, b.name AS branch_name, SUM(dt.total) AS total
      FROM   dispatch_transactions dt
      JOIN   report_periods rp ON rp.id = dt.period_id
      JOIN   branches b        ON b.id  = dt.bid
      WHERE  dt.type_id = ${typeId} ${dateFilter}
      GROUP  BY dt.bid, b.name
      ORDER  BY total ${sortDir}
      LIMIT  ${limit}
    `)
  } else {
    const viewName   = p === 'weekly' ? 'weekly_branch_summary' : 'monthly_branch_summary'
    const dateCol    = p === 'weekly' ? 'week_start' : 'month_start'
    const dateFilter = [
      dateFrom ? `AND ${dateCol} >= '${dateFrom}'` : '',
      dateTo   ? `AND ${dateCol} <= '${dateTo}'`   : '',
    ].join(' ')

    rows = await prisma.$queryRawUnsafe(`
      SELECT bid, branch_name, SUM(total) AS total
      FROM   ${viewName}
      WHERE  type_id = ${typeId} ${dateFilter}
      GROUP  BY bid, branch_name
      ORDER  BY total ${sortDir}
      LIMIT  ${limit}
    `)
  }

  return rows.map(r => ({
    bid:  Number(r.bid),
    name: r.branch_name || `Branch ${r.bid}`,
    total: parseFloat(r.total) || 0,
  }))
}

/**
 * Returns the count of unique branches that have data in the given period.
 *
 * @param {string} period    - 'daily' | 'weekly' | 'monthly'
 * @param {string} [dateFrom]
 * @param {string} [dateTo]
 * @returns {Promise<number>}
 */
async function getActiveBranchCount(period, dateFrom, dateTo) {
  const p = validatePeriod(period)

  if (p === 'daily') {
    const dateFilter = [
      dateFrom ? `AND rp.period_date >= '${dateFrom}'` : '',
      dateTo   ? `AND rp.period_date <= '${dateTo}'`   : '',
    ].join(' ')

    const result = await prisma.$queryRawUnsafe(`
      SELECT COUNT(DISTINCT dt.bid) AS cnt
      FROM   dispatch_transactions dt
      JOIN   report_periods rp ON rp.id = dt.period_id
      WHERE  dt.type_id = 4 ${dateFilter}
    `)
    return Number(result[0]?.cnt) || 0
  }

  const viewName   = p === 'weekly' ? 'weekly_branch_summary' : 'monthly_branch_summary'
  const dateCol    = p === 'weekly' ? 'week_start' : 'month_start'
  const dateFilter = [
    dateFrom ? `AND ${dateCol} >= '${dateFrom}'` : '',
    dateTo   ? `AND ${dateCol} <= '${dateTo}'`   : '',
  ].join(' ')

  const result = await prisma.$queryRawUnsafe(`
    SELECT COUNT(DISTINCT bid) AS cnt
    FROM   ${viewName}
    WHERE  type_id = 4 ${dateFilter}
  `)
  return Number(result[0]?.cnt) || 0
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

module.exports = {
  getSummary,
  getBranches,
  getBranchDetail,
  getItemPerformance,
  getHierarchy,
  compareBranches,
  // Expose helpers for use in RAG service
  ITEM_CODES,
  TYPE_LABELS,
  getI18nLabels,
  getItemNames,
}
