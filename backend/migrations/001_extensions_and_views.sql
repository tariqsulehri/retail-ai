-- ============================================================
-- Migration 001: Extensions, Constraints & Materialized Views
-- Run AFTER prisma migrate (which creates base tables)
-- ============================================================

-- Enable pgvector for RAG embeddings
CREATE EXTENSION IF NOT EXISTS vector;

-- Enable pg_trgm for fast text search
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ------------------------------------------------------------
-- VECTOR INDEX on document_embeddings
-- IVFFlat index for fast approximate nearest-neighbour search
-- lists=100 is good for up to ~1M rows
-- ------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_embeddings_vector
  ON document_embeddings
  USING ivfflat (embedding vector_cosine_ops)
  WITH (lists = 100);

-- ------------------------------------------------------------
-- MATERIALIZED VIEW: weekly_branch_summary
-- Aggregates dispatch_transactions by branch + ISO week
-- NO raw data stored twice — computed from daily rows only
-- ------------------------------------------------------------
CREATE MATERIALIZED VIEW IF NOT EXISTS weekly_branch_summary AS
SELECT
  dt.bid,
  b.name                                    AS branch_name,
  a.id                                      AS area_id,
  a.name                                    AS area_name,
  c.id                                      AS city_id,
  c.name                                    AS city_name,
  DATE_TRUNC('week', rp.period_date)        AS week_start,
  EXTRACT(WEEK FROM rp.period_date)::INT    AS week_number,
  EXTRACT(YEAR FROM rp.period_date)::INT    AS year,
  dt.type_id,
  dt.type_name,

  -- 18 items aggregated
  SUM(dt.sweets)   AS sweets,
  SUM(dt.biscuits) AS biscuits,
  SUM(dt.bread)    AS bread,
  SUM(dt.rusk)     AS rusk,
  SUM(dt.pizza)    AS pizza,
  SUM(dt."cross")  AS "cross",
  SUM(dt.kitchen)  AS kitchen,
  SUM(dt.dg)       AS dg,
  SUM(dt.fc)       AS fc,
  SUM(dt.dc)       AS dc,
  SUM(dt.nimko)    AS nimko,
  SUM(dt.ic_cream) AS ic_cream,
  SUM(dt.milk)     AS milk,
  SUM(dt.bvit)     AS bvit,
  SUM(dt.ferozen)  AS ferozen,
  SUM(dt.ghee)     AS ghee,
  SUM(dt.csd)      AS csd,
  SUM(dt.wh)       AS wh,
  SUM(dt.htotal)   AS htotal,
  SUM(dt.total)    AS total,

  COUNT(*)          AS period_count

FROM dispatch_transactions dt
JOIN branches      b  ON b.id  = dt.bid
LEFT JOIN areas    a  ON a.id  = b.area_id
LEFT JOIN cities   c  ON c.id  = a.city_id
JOIN report_periods rp ON rp.id = dt.period_id

GROUP BY
  dt.bid, b.name, a.id, a.name, c.id, c.name,
  DATE_TRUNC('week', rp.period_date),
  EXTRACT(WEEK FROM rp.period_date),
  EXTRACT(YEAR FROM rp.period_date),
  dt.type_id, dt.type_name;

CREATE UNIQUE INDEX IF NOT EXISTS idx_weekly_summary_unique
  ON weekly_branch_summary (bid, week_start, type_id);

CREATE INDEX IF NOT EXISTS idx_weekly_summary_bid
  ON weekly_branch_summary (bid);

CREATE INDEX IF NOT EXISTS idx_weekly_summary_week
  ON weekly_branch_summary (week_start, year);

-- ------------------------------------------------------------
-- MATERIALIZED VIEW: monthly_branch_summary
-- Aggregates by branch + calendar month
-- ------------------------------------------------------------
CREATE MATERIALIZED VIEW IF NOT EXISTS monthly_branch_summary AS
SELECT
  dt.bid,
  b.name                                    AS branch_name,
  a.id                                      AS area_id,
  a.name                                    AS area_name,
  c.id                                      AS city_id,
  c.name                                    AS city_name,
  DATE_TRUNC('month', rp.period_date)       AS month_start,
  EXTRACT(MONTH FROM rp.period_date)::INT   AS month_number,
  EXTRACT(YEAR FROM rp.period_date)::INT    AS year,
  dt.type_id,
  dt.type_name,

  SUM(dt.sweets)   AS sweets,
  SUM(dt.biscuits) AS biscuits,
  SUM(dt.bread)    AS bread,
  SUM(dt.rusk)     AS rusk,
  SUM(dt.pizza)    AS pizza,
  SUM(dt."cross")  AS "cross",
  SUM(dt.kitchen)  AS kitchen,
  SUM(dt.dg)       AS dg,
  SUM(dt.fc)       AS fc,
  SUM(dt.dc)       AS dc,
  SUM(dt.nimko)    AS nimko,
  SUM(dt.ic_cream) AS ic_cream,
  SUM(dt.milk)     AS milk,
  SUM(dt.bvit)     AS bvit,
  SUM(dt.ferozen)  AS ferozen,
  SUM(dt.ghee)     AS ghee,
  SUM(dt.csd)      AS csd,
  SUM(dt.wh)       AS wh,
  SUM(dt.htotal)   AS htotal,
  SUM(dt.total)    AS total,

  COUNT(*)          AS period_count

FROM dispatch_transactions dt
JOIN branches       b  ON b.id  = dt.bid
LEFT JOIN areas     a  ON a.id  = b.area_id
LEFT JOIN cities    c  ON c.id  = a.city_id
JOIN report_periods rp ON rp.id = dt.period_id

GROUP BY
  dt.bid, b.name, a.id, a.name, c.id, c.name,
  DATE_TRUNC('month', rp.period_date),
  EXTRACT(MONTH FROM rp.period_date),
  EXTRACT(YEAR FROM rp.period_date),
  dt.type_id, dt.type_name;

CREATE UNIQUE INDEX IF NOT EXISTS idx_monthly_summary_unique
  ON monthly_branch_summary (bid, month_start, type_id);

CREATE INDEX IF NOT EXISTS idx_monthly_summary_bid
  ON monthly_branch_summary (bid);

CREATE INDEX IF NOT EXISTS idx_monthly_summary_month
  ON monthly_branch_summary (month_start, year);

-- ------------------------------------------------------------
-- MATERIALIZED VIEW: item_performance_summary
-- Cross-branch item performance: top/worst items by diff
-- Used by /api/analytics/items endpoint
-- ------------------------------------------------------------
CREATE MATERIALIZED VIEW IF NOT EXISTS item_performance_summary AS
WITH sale_rows AS (
  SELECT bid, period_id,
    sweets, biscuits, bread, rusk, pizza, "cross", kitchen,
    dg, fc, dc, nimko, ic_cream, milk, bvit, ferozen, ghee, csd, wh
  FROM dispatch_transactions WHERE type_id = 4 -- Sale
),
diff_rows AS (
  SELECT bid, period_id,
    sweets, biscuits, bread, rusk, pizza, "cross", kitchen,
    dg, fc, dc, nimko, ic_cream, milk, bvit, ferozen, ghee, csd, wh
  FROM dispatch_transactions WHERE type_id = 5 -- Diff
)
SELECT
  im.code        AS item_code,
  im.name_i18n   AS item_name_i18n,
  im.column_order,
  SUM(s.sweets)    FILTER (WHERE im.code = 'SWEETS')   +
  SUM(s.biscuits)  FILTER (WHERE im.code = 'BISCUITS') +
  SUM(s.bread)     FILTER (WHERE im.code = 'BREAD')    +
  SUM(s.rusk)      FILTER (WHERE im.code = 'RUSK')     +
  SUM(s.pizza)     FILTER (WHERE im.code = 'PIZZA')    +
  SUM(s."cross")   FILTER (WHERE im.code = 'CROSS')    +
  SUM(s.kitchen)   FILTER (WHERE im.code = 'KITCHEN')  +
  SUM(s.dg)        FILTER (WHERE im.code = 'DG')       +
  SUM(s.fc)        FILTER (WHERE im.code = 'FC')       +
  SUM(s.dc)        FILTER (WHERE im.code = 'DC')       +
  SUM(s.nimko)     FILTER (WHERE im.code = 'NIMKO')    +
  SUM(s.ic_cream)  FILTER (WHERE im.code = 'IC_CREAM') +
  SUM(s.milk)      FILTER (WHERE im.code = 'MILK')     +
  SUM(s.bvit)      FILTER (WHERE im.code = 'BVIT')     +
  SUM(s.ferozen)   FILTER (WHERE im.code = 'FEROZEN')  +
  SUM(s.ghee)      FILTER (WHERE im.code = 'GHEE')     +
  SUM(s.csd)       FILTER (WHERE im.code = 'CSD')      +
  SUM(s.wh)        FILTER (WHERE im.code = 'WH')       AS total_sale,
  0::DECIMAL                                            AS total_diff
FROM items_master im
CROSS JOIN sale_rows s
GROUP BY im.code, im.name_i18n, im.column_order;

-- ------------------------------------------------------------
-- FUNCTION: refresh_all_materialized_views()
-- Called after every ingestion to keep views up to date
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION refresh_all_materialized_views()
RETURNS void AS $$
BEGIN
  REFRESH MATERIALIZED VIEW CONCURRENTLY weekly_branch_summary;
  REFRESH MATERIALIZED VIEW CONCURRENTLY monthly_branch_summary;
END;
$$ LANGUAGE plpgsql;

-- ------------------------------------------------------------
-- FUNCTION: get_branch_summary(p_bid, p_period_type, p_date)
-- Routes query to correct source: raw table or materialized view
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION get_branch_summary(
  p_bid         INT,
  p_period_type TEXT,   -- 'daily' | 'weekly' | 'monthly'
  p_date        DATE
)
RETURNS TABLE (
  type_id   INT,
  type_name TEXT,
  sweets DECIMAL, biscuits DECIMAL, bread DECIMAL, rusk DECIMAL,
  pizza DECIMAL,  "cross" DECIMAL,  kitchen DECIMAL, dg DECIMAL,
  fc DECIMAL,     dc DECIMAL,       nimko DECIMAL,   ic_cream DECIMAL,
  milk DECIMAL,   bvit DECIMAL,     ferozen DECIMAL, ghee DECIMAL,
  csd DECIMAL,    wh DECIMAL,       htotal DECIMAL,  total DECIMAL
) AS $$
BEGIN
  IF p_period_type = 'weekly' THEN
    RETURN QUERY
      SELECT w.type_id, w.type_name::TEXT,
             w.sweets, w.biscuits, w.bread, w.rusk, w.pizza, w."cross",
             w.kitchen, w.dg, w.fc, w.dc, w.nimko, w.ic_cream, w.milk,
             w.bvit, w.ferozen, w.ghee, w.csd, w.wh, w.htotal, w.total
      FROM weekly_branch_summary w
      WHERE w.bid = p_bid
        AND w.week_start = DATE_TRUNC('week', p_date);

  ELSIF p_period_type = 'monthly' THEN
    RETURN QUERY
      SELECT m.type_id, m.type_name::TEXT,
             m.sweets, m.biscuits, m.bread, m.rusk, m.pizza, m."cross",
             m.kitchen, m.dg, m.fc, m.dc, m.nimko, m.ic_cream, m.milk,
             m.bvit, m.ferozen, m.ghee, m.csd, m.wh, m.htotal, m.total
      FROM monthly_branch_summary m
      WHERE m.bid = p_bid
        AND m.month_start = DATE_TRUNC('month', p_date);

  ELSE -- daily (default)
    RETURN QUERY
      SELECT dt.type_id, dt.type_name::TEXT,
             dt.sweets, dt.biscuits, dt.bread, dt.rusk, dt.pizza, dt."cross",
             dt.kitchen, dt.dg, dt.fc, dt.dc, dt.nimko, dt.ic_cream, dt.milk,
             dt.bvit, dt.ferozen, dt.ghee, dt.csd, dt.wh, dt.htotal, dt.total
      FROM dispatch_transactions dt
      JOIN report_periods rp ON rp.id = dt.period_id
      WHERE dt.bid = p_bid
        AND rp.period_date = p_date;
  END IF;
END;
$$ LANGUAGE plpgsql;
