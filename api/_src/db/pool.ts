import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { env } from '../config/env.js';

const { Pool } = pg;

const rawDbUrl = env.databaseUrl;
const usePglite =
  rawDbUrl.startsWith('pglite://') ||
  (!rawDbUrl && (env.isVercel || !process.env.PG_HOST));

function resolveRootDir(): string {
  const cwd = process.cwd();
  const candidates = [cwd, path.resolve(cwd, '..'), path.resolve(import.meta.dirname, '..', '..', '..')];
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'db', 'migrations'))) return c;
  }
  return path.resolve(import.meta.dirname, '..', '..', '..');
}

export const ROOT_DIR = resolveRootDir();

function buildPgPoolConfig(connectionString: string, max: number): pg.PoolConfig {
  const trimmed = connectionString.trim();
  const m = trimmed.match(/^(postgres(?:ql)?):\/\/([^:]+):([^@]+)@([^/:]+)(?::(\d+))?\/([^?]+)(?:\?(.*))?$/i);
  if (m) {
    const rawUser = m[2];
    const rawPassword = m[3];
    const host = m[4];
    const port = m[5] ? Number(m[5]) : 5432;
    const dbName = m[6];
    const safeDecode = (val: string) => {
      try { return decodeURIComponent(val); } catch { return val; }
    };
    const useSsl = host !== 'localhost' && host !== '127.0.0.1';
    return {
      host,
      port,
      user: safeDecode(rawUser),
      password: safeDecode(rawPassword),
      database: dbName,
      max,
      idleTimeoutMillis: 30000,
      ssl: useSsl ? { rejectUnauthorized: false } : undefined,
    };
  }
  const useSsl = !trimmed.includes('localhost') && !trimmed.includes('127.0.0.1');
  return {
    connectionString: trimmed,
    max,
    idleTimeoutMillis: 30000,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
  };
}

function createPgliteAdapter(rawUrl: string) {
  const dataDir =
    process.env.PGLITE_DATA_DIR ||
    (rawUrl.startsWith('pglite://')
      ? rawUrl.replace('pglite://', '')
      : env.isVercel
        ? path.join(os.tmpdir(), '.streamsphere-pglite')
        : '.local-pglite');

  let dbPromise: Promise<any> | null = null;
  let mutex: Promise<void> = Promise.resolve();

  async function getDb() {
    if (!dbPromise) {
      dbPromise = (async () => {
        const { PGlite } = await import('@electric-sql/pglite');
        const { pg_trgm } = await import('@electric-sql/pglite/contrib/pg_trgm');
        const resolved = dataDir === 'memory' || process.env.NODE_ENV === 'test'
          ? 'memory://'
          : path.resolve(dataDir);
        if (resolved !== 'memory://') {
          fs.mkdirSync(resolved, { recursive: true });
        }
        const db = new PGlite(resolved, { extensions: { pg_trgm } });
        await db.waitReady;
        return db;
      })();
    }
    return dbPromise;
  }

  function runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const next = mutex.then(fn, fn);
    mutex = next.then(() => undefined, () => undefined);
    return next;
  }

  async function execQuery(db: any, text: string, params?: unknown[]) {
    const trimmed = text.trim().toUpperCase();
    if (!params?.length && (trimmed.startsWith('CREATE ') || trimmed.startsWith('DO ') || trimmed.startsWith('--') || trimmed.includes(';'))) {
      await db.exec(text);
      return { rows: [], rowCount: 0, command: '', oid: 0, fields: [] };
    }
    const r = await db.query(text, params);
    return {
      rows: r.rows ?? [],
      rowCount: r.rows && r.rows.length > 0 ? r.rows.length : (r.affectedRows ?? 0),
      command: '',
      oid: 0,
      fields: r.fields ?? [],
    };
  }

  return {
    async query(text: string, params?: unknown[]) {
      const db = await getDb();
      return runExclusive(() => execQuery(db, text, params));
    },
    async connect(): Promise<pg.PoolClient> {
      const db = await getDb();
      let releaseLock: () => void = () => {};
      const acquired = new Promise<void>((resolve) => {
        const prev = mutex;
        let done!: () => void;
        mutex = new Promise<void>((r) => { done = r; });
        releaseLock = done;
        prev.then(resolve, resolve);
      });
      await acquired;
      return {
        query: (text: string, params?: unknown[]) => execQuery(db, text, params),
        release: () => releaseLock(),
      } as unknown as pg.PoolClient;
    },
    async end() {
      if (dbPromise) {
        const db = await dbPromise;
        await db.close();
        dbPromise = null;
      }
    },
  };
}

export const dbPool: pg.Pool = usePglite
  ? (createPgliteAdapter(rawDbUrl) as unknown as pg.Pool)
  : new Pool(buildPgPoolConfig(rawDbUrl, env.isVercel ? 5 : 12));

let initPromise: Promise<void> | null = null;
let initDone = false;
const initAls = new AsyncLocalStorage<boolean>();

export async function ensureDbInitialized(): Promise<void> {
  if (initDone || initAls.getStore() || process.env.NODE_ENV === 'test' || process.env.SKIP_AUTO_INIT === 'true') {
    return;
  }
  if (!initPromise) {
    initPromise = initAls.run(true, async () => {
      if (usePglite || process.env.AUTO_MIGRATE === 'true') {
        const { runMigrations } = await import('./migrate.js');
        const { seedDatabase } = await import('./seed.js');
        await runMigrations();
        await seedDatabase();
      }
      initDone = true;
    }).catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
}

export async function withTx<T>(fn: (client: pg.PoolClient) => Promise<T>, existingClient?: pg.PoolClient): Promise<T> {
  if (existingClient) return fn(existingClient);
  await ensureDbInitialized();
  const client = await dbPool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
