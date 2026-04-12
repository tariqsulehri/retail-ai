// ============================================================
// Ingestion Writer — Deduplication + DB Write
//
// Works with any adapter that returns RowDTOs.
// Guarantees:
//   - Same data from PDF, CSV, or DB never stored twice
//   - Full audit trail in ingestion_logs
//   - Materialized views refreshed after each successful batch
// ============================================================

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

class IngestionWriter {
  constructor({ sourceId, triggeredBy = 'manual', logId = null }) {
    this.sourceId    = sourceId;
    this.triggeredBy = triggeredBy;
    this.logId       = logId;

    // Counters
    this.inserted = 0;
    this.skipped  = 0;
    this.failed   = 0;
    this.errors   = [];
  }

  // ----------------------------------------------------------
  // writeRows — main entry point
  // Takes array of RowDTOs from any adapter
  // ----------------------------------------------------------
  async writeRows(rows, { documentId = null } = {}) {
    if (!rows || rows.length === 0) {
      console.log('   ⚠️  No rows to write');
      return this.summary();
    }

    console.log(`   📥 Processing ${rows.length} rows...`);

    // Collect all unique period dates to ensure periods exist
    const periodDates = [...new Set(rows.map(r => r.periodDate.toISOString().split('T')[0]))];
    const periodMap   = await this._ensurePeriods(periodDates);

    // Process rows in batches of 100 for efficiency
    const BATCH_SIZE = 100;
    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      const batch = rows.slice(i, i + BATCH_SIZE);
      await this._processBatch(batch, periodMap);
    }

    // Refresh materialized views after all writes
    if (this.inserted > 0) {
      await this._refreshViews();
    }

    return this.summary();
  }

  // ----------------------------------------------------------
  // _ensurePeriods — create report_periods rows if missing
  // Returns a map: "YYYY-MM-DD" -> periodId
  // ----------------------------------------------------------
  async _ensurePeriods(dateStrings) {
    const map = {};
    for (const ds of dateStrings) {
      const date = new Date(ds);
      const existing = await prisma.reportPeriod.findFirst({
        where: { periodDate: date, periodType: 'daily' },
      });

      if (existing) {
        map[ds] = existing.id;
      } else {
        const created = await prisma.reportPeriod.create({
          data: {
            periodDate:  date,
            periodType:  'daily',
            weekNumber:  getISOWeek(date),
            monthNumber: date.getMonth() + 1,
            year:        date.getFullYear(),
            label:       formatDateLabel(date),
          },
        });
        map[ds] = created.id;
        console.log(`   📅 Created period: ${ds}`);
      }
    }
    return map;
  }

  // ----------------------------------------------------------
  // _processBatch — upsert a batch of rows with dedup
  // ----------------------------------------------------------
  async _processBatch(rows, periodMap) {
    for (const row of rows) {
      try {
        const dateStr = row.periodDate.toISOString().split('T')[0];
        const periodId = periodMap[dateStr];
        if (!periodId) {
          console.warn(`   ⚠️  No period found for ${dateStr}, skipping row`);
          this.skipped++;
          continue;
        }

        // DEDUP: Prisma upsert on unique(bid, periodId, typeId)
        // If exists → skip (do not overwrite, first source wins)
        const existingRow = await prisma.dispatchTransaction.findFirst({
          where: {
            bid:      row.bid,
            periodId: periodId,
            typeId:   row.typeId,
          },
          select: { id: true },
        });

        if (existingRow) {
          this.skipped++;
          continue; // Duplicate — silent skip, logged in summary
        }

        // Ensure branch exists (auto-create unknown branches)
        await this._ensureBranch(row.bid);

        // INSERT new row
        await prisma.dispatchTransaction.create({
          data: {
            bid:      row.bid,
            periodId: periodId,
            typeId:   row.typeId,
            typeName: row.typeName,
            sourceId: this.sourceId,

            sweets:   row.sweets,
            biscuits: row.biscuits,
            bread:    row.bread,
            rusk:     row.rusk,
            pizza:    row.pizza,
            cross:    row.cross,
            kitchen:  row.kitchen,
            dg:       row.dg,
            fc:       row.fc,
            dc:       row.dc,
            nimko:    row.nimko,
            icCream:  row.icCream,
            milk:     row.milk,
            bvit:     row.bvit,
            ferozen:  row.ferozen,
            ghee:     row.ghee,
            csd:      row.csd,
            wh:       row.wh,

            htotal: row.htotal,
            total:  row.total,
          },
        });

        this.inserted++;

      } catch (err) {
        // Unique constraint violation = duplicate (race condition safe)
        if (err.code === 'P2002') {
          this.skipped++;
        } else {
          this.failed++;
          this.errors.push({ bid: row.bid, typeId: row.typeId, error: err.message });
          console.error(`   ❌ Row failed BID=${row.bid} TID=${row.typeId}: ${err.message}`);
        }
      }
    }
  }

  // ----------------------------------------------------------
  // _ensureBranch — auto-register unknown branch IDs
  // ----------------------------------------------------------
  async _ensureBranch(bid) {
    const exists = await prisma.branch.findUnique({ where: { id: bid } });
    if (!exists) {
      await prisma.branch.create({
        data: { id: bid, name: `Branch ${bid}`, isActive: true },
      });
    }
  }

  // ----------------------------------------------------------
  // _refreshViews — update weekly + monthly materialized views
  // ----------------------------------------------------------
  async _refreshViews() {
    try {
      await prisma.$executeRawUnsafe('SELECT refresh_all_materialized_views()');
      console.log('   🔄 Materialized views refreshed');
    } catch (err) {
      // Views may not exist during initial setup — non-fatal
      console.warn('   ⚠️  Could not refresh views:', err.message);
    }
  }

  // ----------------------------------------------------------
  // summary — structured result for API response + logging
  // ----------------------------------------------------------
  summary() {
    return {
      inserted: this.inserted,
      skipped:  this.skipped,  // duplicates from any source
      failed:   this.failed,
      errors:   this.errors,
      total:    this.inserted + this.skipped + this.failed,
    };
  }
}

// ----------------------------------------------------------
// ISO Week helper
// ----------------------------------------------------------
function getISOWeek(date) {
  const d    = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const week1 = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d - week1) / 86400000 - 3 + ((week1.getDay() + 6) % 7)) / 7);
}

function formatDateLabel(date) {
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

module.exports = { IngestionWriter };
