import "server-only";
import { getDb, schema } from "./db";
import { newId, nowIso } from "./util";

/** Minimal audit trail. Never pass secrets or unnecessary personal data in `details`. */
export function audit(userId: string, action: string, entityType?: string | null, entityId?: string | null, details: Record<string, unknown> = {}) {
  getDb()
    .insert(schema.auditEvents)
    .values({ id: newId(), userId, action, entityType: entityType ?? null, entityId: entityId ?? null, details, createdAt: nowIso() })
    .run();
}
