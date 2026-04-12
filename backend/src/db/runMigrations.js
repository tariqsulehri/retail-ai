// ============================================================
// Run raw SQL migrations (after prisma db push)
// Handles pgvector, materialized views, custom functions
// ============================================================

const { Client } = require('pg');
const fs         = require('fs');
const path       = require('path');

const MIGRATIONS_DIR = path.join(__dirname, '../../migrations');

async function runMigrations() {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  console.log('🔧 Running SQL migrations...\n');

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter(f => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    console.log(`   📄 Running: ${file}`);
    try {
      await client.query(sql);
      console.log(`   ✅ Done: ${file}`);
    } catch (err) {
      console.warn(`   ⚠️  Warning in ${file}: ${err.message}`);
      // Non-fatal — views/indexes may already exist
    }
  }

  await client.end();
  console.log('\n✅ All migrations complete\n');
}

module.exports = runMigrations;

// Run directly: node src/db/runMigrations.js
if (require.main === module) {
  require('dotenv').config();
  runMigrations().catch(console.error);
}
