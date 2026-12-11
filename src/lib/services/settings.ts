import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import type { UserSettings } from "../db/schema";
import { nowIso } from "../util";

export const DEFAULT_SCORING = {
  weights: { mandatory: 3, preferred: 1, unclear: 1 },
  criticalMultiplier: 1,
  thresholds: { strong: 75, stretch: 50, coverageWarning: 70 },
};

export function getPreferences(userId: string) {
  const db = getDb();
  let p = db.select().from(schema.preferences).where(eq(schema.preferences.userId, userId)).get();
  if (!p) {
    db.insert(schema.preferences).values({ userId, updatedAt: nowIso() }).run();
    p = db.select().from(schema.preferences).where(eq(schema.preferences.userId, userId)).get()!;
  }
  return p;
}

export function getUserSettings(userId: string): UserSettings {
  return getPreferences(userId).settings ?? {};
}

export function getScoringConfig(userId: string) {
  const s = getUserSettings(userId).scoring ?? {};
  return {
    weights: { ...DEFAULT_SCORING.weights, ...(s.weights ?? {}) },
    criticalMultiplier: s.criticalMultiplier ?? DEFAULT_SCORING.criticalMultiplier,
    thresholds: { ...DEFAULT_SCORING.thresholds, ...(s.thresholds ?? {}) },
  };
}

export function updateUserSettings(userId: string, patch: Partial<UserSettings>): UserSettings {
  const current = getUserSettings(userId);
  const next = { ...current, ...patch };
  getDb().update(schema.preferences).set({ settings: next, updatedAt: nowIso() }).where(eq(schema.preferences.userId, userId)).run();
  return next;
}
