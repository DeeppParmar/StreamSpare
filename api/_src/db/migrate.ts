import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { dbPool, ROOT_DIR } from './pool.js';
import { sha256Hex } from '../utils/crypto.js';

export async function runMigrations(): Promise<void> {
  const migDir = path.join(ROOT_DIR, 'db', 'migrations');
  const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();

  await dbPool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      sha256 TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  for (const file of files) {
    const sql = fs.readFileSync(path.join(migDir, file), 'utf8');
    const hash = sha256Hex(sql);
    const existing = await dbPool.query<{ sha256: string }>(
      `SELECT sha256 FROM schema_migrations WHERE filename = $1`,
      [file]
    );
    if ((existing.rowCount ?? 0) > 0) {
      continue;
    }
    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query(
        `INSERT INTO schema_migrations (filename, sha256) VALUES ($1, $2)`,
        [file, hash]
      );
      await client.query('COMMIT');
      console.log(`Applied migration: ${file}`);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runMigrations()
    .then(() => process.exit(0))
    .catch((e) => { console.error(e); process.exit(1); });
}
