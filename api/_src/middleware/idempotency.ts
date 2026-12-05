import type pg from 'pg';
import type { Request } from 'express';
import { sha256Hex } from '../utils/crypto.js';
import { Errors } from '../utils/errors.js';

export async function withIdempotency<T>(
  client: pg.PoolClient,
  actorId: string | null,
  req: Request,
  fn: () => Promise<{ status: number; body: T }>
): Promise<{ status: number; body: T }> {
  const key = (req.headers['idempotency-key'] as string | undefined)?.trim();
  if (!key) {
    return fn();
  }
  const method = req.method.toUpperCase();
  const routePath = req.path;
  const reqHash = sha256Hex(JSON.stringify(req.body ?? {}));

  const existing = await client.query<{
    request_hash: string;
    response_status: number;
    response_body: T;
  }>(
    `SELECT request_hash, response_status, response_body
     FROM idempotency_keys
     WHERE idempotency_key = $1 AND method = $2 AND path = $3`,
    [key, method, routePath]
  );

  if ((existing.rowCount ?? 0) > 0) {
    const row = existing.rows[0];
    if (row.request_hash !== reqHash) {
      throw Errors.conflict('Idempotency-Key reused with a different request payload');
    }
    return { status: row.response_status, body: row.response_body };
  }

  const out = await fn();
  await client.query(
    `INSERT INTO idempotency_keys (actor_id, idempotency_key, method, path, request_hash, response_status, response_body)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [actorId, key, method, routePath, reqHash, out.status, JSON.stringify(out.body)]
  );
  return out;
}
