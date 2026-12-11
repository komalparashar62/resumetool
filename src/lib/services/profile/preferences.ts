import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "../../db";
import { nowIso } from "../../util";
import { audit } from "../../audit";
import { getPreferences } from "../settings";
import { markProfileChanged } from "../stale";

/** Public shape of career preferences (no internal settings blob). Unknown values stay null/empty — never inferred. */
export function readPreferences(userId: string) {
  const p = getPreferences(userId);
  return {
    targetRoles: p.targetRoles,
    industries: p.industries,
    countries: p.countries,
    languages: p.languages,
    compensationMin: p.compensationMin,
    compensationCurrency: p.compensationCurrency,
    compensationNotes: p.compensationNotes,
    workAuthorisation: p.workAuthorisation,
    noticePeriod: p.noticePeriod,
    workModel: p.workModel,
    relocationPriorities: p.relocationPriorities,
    timezone: p.timezone,
    onboardingCompletedAt: p.onboardingCompletedAt,
    updatedAt: p.updatedAt,
  };
}

export function updatePreferences(userId: string, patch: Record<string, unknown>) {
  getPreferences(userId);
  const values: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) values[k] = v;
  if (Object.keys(values).length) {
    getDb()
      .update(schema.preferences)
      .set({ ...values, updatedAt: nowIso() })
      .where(eq(schema.preferences.userId, userId))
      .run();
    audit(userId, "preferences.update", "preferences", userId, { fields: Object.keys(values) });
    // Eligibility and fit depend on preferences (countries, work authorisation): analyses become stale.
    if (["countries", "workAuthorisation", "targetRoles", "workModel", "languages"].some((k) => k in values)) markProfileChanged(userId, []);
  }
  return readPreferences(userId);
}

export function completeOnboarding(userId: string) {
  getPreferences(userId);
  const now = nowIso();
  getDb().update(schema.preferences).set({ onboardingCompletedAt: now, updatedAt: now }).where(eq(schema.preferences.userId, userId)).run();
  audit(userId, "onboarding.complete", "preferences", userId);
  return readPreferences(userId);
}
