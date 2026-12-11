import { isNull } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "../db/schema";
import { LOCALE_SEEDS } from "./locales";
import { newId, nowIso } from "../util";

/** Idempotently seed system defaults (country locale profiles). Never seeds personal data. */
export function ensureSystemSeed(db: BetterSQLite3Database<typeof schema>) {
  const existing = new Set(
    db
      .select({ code: schema.localeRules.code })
      .from(schema.localeRules)
      .where(isNull(schema.localeRules.userId))
      .all()
      .map((r) => r.code),
  );
  for (const seed of LOCALE_SEEDS) {
    if (existing.has(seed.code)) continue;
    db.insert(schema.localeRules)
      .values({ id: newId(), userId: null, code: seed.code, name: seed.name, version: 1, rules: seed.rules, sources: seed.sources, verificationStatus: "unverified", reviewedAt: null, isActive: true, createdAt: nowIso() })
      .run();
  }
}
