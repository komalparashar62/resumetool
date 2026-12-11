import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { newId, normalizeName, nowIso } from "../util";

/** Find a company by normalised name (and domain if given) or create it. Entity is unconfirmed until the user confirms. */
export function findOrCreateCompany(userId: string, name: string, domain?: string | null) {
  const db = getDb();
  const normalizedName = normalizeName(name) || name.toLowerCase();
  const candidates = db
    .select()
    .from(schema.companies)
    .where(and(eq(schema.companies.userId, userId), eq(schema.companies.normalizedName, normalizedName)))
    .all();
  const match = domain ? (candidates.find((c) => c.domain === domain) ?? candidates.find((c) => !c.domain)) : candidates[0];
  if (match) {
    if (domain && !match.domain) db.update(schema.companies).set({ domain, updatedAt: nowIso() }).where(eq(schema.companies.id, match.id)).run();
    return { ...match, domain: match.domain ?? domain ?? null };
  }
  const now = nowIso();
  const row = { id: newId(), userId, name: name.trim(), normalizedName, domain: domain ?? null, entityConfirmed: false, notes: null, createdAt: now, updatedAt: now };
  db.insert(schema.companies).values(row).run();
  return row;
}
