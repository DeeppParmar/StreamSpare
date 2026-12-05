import type pg from 'pg';

export async function writeAuditLog(
  client: pg.PoolClient,
  entry: {
    actorId: string | null;
    actorRole: string | null;
    action: string;
    entityType: string;
    entityId: string;
    beforeState?: unknown;
    afterState?: unknown;
    requestId: string;
  }
): Promise<void> {
  await client.query(
    `INSERT INTO audit_log (actor_id, actor_role, action, entity_type, entity_id, before_state, after_state, request_id)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)`,
    [
      entry.actorId,
      entry.actorRole,
      entry.action,
      entry.entityType,
      entry.entityId,
      entry.beforeState ? JSON.stringify(entry.beforeState) : null,
      entry.afterState ? JSON.stringify(entry.afterState) : null,
      entry.requestId,
    ]
  );
}
