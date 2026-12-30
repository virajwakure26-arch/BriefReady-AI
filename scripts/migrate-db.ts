import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { closeDbPool, getDbPool, isPostgresConfigured } from '../server/db.js';

dotenv.config();

async function runMigrations() {
  if (!isPostgresConfigured()) {
    console.error('DATABASE_URL is not configured. Set a real PostgreSQL connection string before running migrations.');
    process.exit(1);
  }

  const migrationsDir = path.resolve(process.cwd(), 'db', 'migrations');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const pool = getDbPool();
  const client = await pool.connect();

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const appliedRes = await client.query<{ filename: string }>('SELECT filename FROM schema_migrations');
    const applied = new Set(appliedRes.rows.map((r) => r.filename));

    for (const file of files) {
      if (applied.has(file)) {
        console.info(`[skip] ${file} (already applied)`);
        continue;
      }
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8');
      console.info(`[apply] ${file}`);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.info(`[ok] ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    console.info('All PostgreSQL migrations are up to date.');
  } finally {
    client.release();
    await closeDbPool();
  }
}

runMigrations().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
