-- ============================================================
-- Migration 002: Shop Sales table + analytics views
-- Data: year/month/shop/department/dispatch/cutting/wastage
-- 94,849 rows, 214 shops, 22 departments, 2023-2026
-- ============================================================

-- Main fact table (created by prisma db push, this adds indexes + views)

-- ── Materialized view: shop monthly aggregates ───────────────
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_shop_monthly AS
SELECT
  year,
  month,
  shop_id,
  shop_code,
  SUM(dispatch)              AS total_dispatch,
  SUM(cutting)               AS total_cutting,
  SUM(wastage)               AS total_wastage,
  SUM(dispatch - cutting - wastage) AS net_sale,
  CASE WHEN SUM(dispatch) > 0
    THEN ROUND(SUM(wastage)::numeric / SUM(dispatch)::numeric * 100, 2)
    ELSE 0
  END                        AS wastage_pct,
  CASE WHEN SUM(dispatch) > 0
    THEN ROUND((SUM(dispatch - cutting - wastage))::numeric / SUM(dispatch)::numeric * 100, 2)
    ELSE 0
  END                        AS efficiency_pct
FROM shop_sales
GROUP BY year, month, shop_id, shop_code
WITH DATA;

CREATE UNIQUE INDEX IF NOT EXISTS uix_mv_shop_monthly
  ON mv_shop_monthly (year, month, shop_id);

-- ── Materialized view: shop annual aggregates ────────────────
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_shop_annual AS
SELECT
  year,
  shop_id,
  shop_code,
  SUM(dispatch)              AS total_dispatch,
  SUM(cutting)               AS total_cutting,
  SUM(wastage)               AS total_wastage,
  SUM(dispatch - cutting - wastage) AS net_sale,
  CASE WHEN SUM(dispatch) > 0
    THEN ROUND(SUM(wastage)::numeric / SUM(dispatch)::numeric * 100, 2)
    ELSE 0
  END                        AS wastage_pct
FROM shop_sales
GROUP BY year, shop_id, shop_code
WITH DATA;

CREATE UNIQUE INDEX IF NOT EXISTS uix_mv_shop_annual
  ON mv_shop_annual (year, shop_id);

-- ── Materialized view: department monthly aggregates ─────────
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_dept_monthly AS
SELECT
  year,
  month,
  department,
  SUM(dispatch)  AS total_dispatch,
  SUM(cutting)   AS total_cutting,
  SUM(wastage)   AS total_wastage,
  CASE WHEN SUM(dispatch) > 0
    THEN ROUND(SUM(wastage)::numeric / SUM(dispatch)::numeric * 100, 2)
    ELSE 0
  END            AS wastage_pct
FROM shop_sales
GROUP BY year, month, department
WITH DATA;

CREATE UNIQUE INDEX IF NOT EXISTS uix_mv_dept_monthly
  ON mv_dept_monthly (year, month, department);

-- ── Materialized view: department annual aggregates ──────────
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_dept_annual AS
SELECT
  year,
  department,
  SUM(dispatch)  AS total_dispatch,
  SUM(cutting)   AS total_cutting,
  SUM(wastage)   AS total_wastage,
  CASE WHEN SUM(dispatch) > 0
    THEN ROUND(SUM(wastage)::numeric / SUM(dispatch)::numeric * 100, 2)
    ELSE 0
  END            AS wastage_pct
FROM shop_sales
GROUP BY year, department
WITH DATA;

CREATE UNIQUE INDEX IF NOT EXISTS uix_mv_dept_annual
  ON mv_dept_annual (year, department);

-- ── Refresh function ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION refresh_shop_views() RETURNS void AS $$
BEGIN
  REFRESH MATERIALIZED VIEW CONCURRENTLY mv_shop_monthly;
  REFRESH MATERIALIZED VIEW CONCURRENTLY mv_shop_annual;
  REFRESH MATERIALIZED VIEW CONCURRENTLY mv_dept_monthly;
  REFRESH MATERIALIZED VIEW CONCURRENTLY mv_dept_annual;
END;
$$ LANGUAGE plpgsql;
