import "server-only";
import { and, desc, eq, isNull, or } from "drizzle-orm";
import { getDb, schema } from "../../db";
import type { LocaleRuleSet } from "../../db/schema";
import { LOCALE_CODES } from "../../seed/locales";
import { newId, nowIso } from "../../util";
import { badRequest, notFound } from "../../errors";
import { audit } from "../../audit";
import { z } from "zod";

export type LocaleRule = typeof schema.localeRules.$inferSelect;

function systemRule(code: string): LocaleRule | undefined {
  return getDb()
    .select()
    .from(schema.localeRules)
    .where(and(eq(schema.localeRules.code, code), isNull(schema.localeRules.userId)))
    .orderBy(desc(schema.localeRules.version))
    .get();
}

function latestUserRule(userId: string, code: string): LocaleRule | undefined {
  return getDb()
    .select()
    .from(schema.localeRules)
    .where(and(eq(schema.localeRules.code, code), eq(schema.localeRules.userId, userId), eq(schema.localeRules.isActive, true)))
    .orderBy(desc(schema.localeRules.version))
    .get();
}

/** The user's latest active version for `code`, else the system default; unknown codes fall back to GENERIC. */
export function getLocaleRule(userId: string, code: string): LocaleRule {
  const c = (code || "GENERIC").toUpperCase();
  const r = latestUserRule(userId, c) ?? systemRule(c);
  if (r) return r;
  const g = latestUserRule(userId, "GENERIC") ?? systemRule("GENERIC");
  if (!g) throw notFound("Locale rule");
  return g;
}

/** A locale rule row the user may read (own or system) by id. */
export function getReadableLocaleRule(userId: string, id: string): LocaleRule {
  const r = getDb()
    .select()
    .from(schema.localeRules)
    .where(and(eq(schema.localeRules.id, id), or(isNull(schema.localeRules.userId), eq(schema.localeRules.userId, userId))))
    .get();
  if (!r) throw notFound("Locale rule");
  return r;
}

export function listLocaleRules(userId: string) {
  const rows = getDb()
    .select()
    .from(schema.localeRules)
    .where(or(isNull(schema.localeRules.userId), eq(schema.localeRules.userId, userId)))
    .orderBy(desc(schema.localeRules.version))
    .all();
  const codes = [...new Set([...LOCALE_CODES, ...rows.map((r) => r.code)])];
  return codes.map((code) => {
    const effective = getLocaleRule(userId, code);
    const history = rows.filter((r) => r.code === code);
    return { code, effective, isUserVersion: effective.userId === userId, history };
  });
}

const RuleSetSchema = z.object({
  pageSize: z.enum(["A4", "LETTER"]),
  lengthPages: z.object({ min: z.number().int().min(1).max(5), max: z.number().int().min(1).max(6) }),
  spelling: z.enum(["en-US", "en-GB", "en-CA", "en-AU", "en-IN", "other"]),
  dateFormat: z.string().min(4).max(20).regex(/YYYY/, "Date format must contain YYYY"),
  sectionLabels: z.record(z.string(), z.string().min(1).max(60)),
  contactConventions: z.string().max(1000),
  photo: z.enum(["omit", "optional", "common"]),
  personalData: z.object({
    dateOfBirth: z.enum(["omit", "optional"]),
    maritalStatus: z.enum(["omit", "optional"]),
    nationality: z.enum(["omit", "optional"]),
    fullAddress: z.enum(["omit", "optional"]),
  }),
  notes: z.array(z.string().max(500)).max(30),
});
export const SaveLocaleRuleInput = z.object({
  code: z.string().min(2).max(20),
  name: z.string().min(1).max(100).nullable().optional(),
  rules: RuleSetSchema,
  sources: z.array(z.object({ title: z.string().min(1).max(200), url: z.string().url().max(500), reviewedAt: z.string().max(40).nullable() })).max(20),
  acknowledgePersonalDataOverride: z.boolean().optional(),
});

/** Personal-data/photo fields that deviate from the ATS-safe "omit" default. */
export function personalDataOverrides(rules: LocaleRuleSet): string[] {
  const out: string[] = [];
  if (rules.photo !== "omit") out.push(`photo: ${rules.photo}`);
  for (const [k, v] of Object.entries(rules.personalData)) if (v !== "omit") out.push(`${k}: ${v}`);
  return out;
}

/**
 * Editing a locale profile creates a new user-owned version (version + 1) marked "unverified".
 * Photo/personal-data overrides require an explicit acknowledgement (deliberate, lawful employer requirement).
 */
export function saveLocaleRule(userId: string, input: z.infer<typeof SaveLocaleRuleInput>) {
  const code = input.code.toUpperCase();
  if (!/^[A-Z_]+$/.test(code)) throw badRequest("Locale code must be letters only (e.g. US, UK, GENERIC)");
  if (input.rules.lengthPages.min > input.rules.lengthPages.max) throw badRequest("Minimum pages cannot exceed maximum pages");
  const overrides = personalDataOverrides(input.rules);
  if (overrides.length && !input.acknowledgePersonalDataOverride) {
    throw badRequest("Photo or personal-data overrides need explicit confirmation that a lawful, relevant employer requirement applies.", { overrides });
  }
  const db = getDb();
  const prev = getLocaleRule(userId, code);
  const maxVersion = db
    .select({ v: schema.localeRules.version })
    .from(schema.localeRules)
    .where(and(eq(schema.localeRules.code, code), or(isNull(schema.localeRules.userId), eq(schema.localeRules.userId, userId))))
    .all()
    .reduce((m, r) => Math.max(m, r.v), 0);
  const id = newId();
  db.update(schema.localeRules).set({ isActive: false }).where(and(eq(schema.localeRules.code, code), eq(schema.localeRules.userId, userId))).run();
  db.insert(schema.localeRules)
    .values({
      id,
      userId,
      code,
      name: input.name?.trim() || prev?.name || code,
      version: maxVersion + 1,
      rules: input.rules as LocaleRuleSet,
      sources: input.sources,
      verificationStatus: "unverified",
      reviewedAt: null,
      isActive: true,
      createdAt: nowIso(),
    })
    .run();
  audit(userId, "locale_rule.saved", "locale_rule", id, { code, version: maxVersion + 1, overrides });
  const row = getReadableLocaleRule(userId, id);
  return { rule: row, warnings: overrides.length ? [`Personal-data override active (${overrides.join(", ")}). The ATS template still never includes data you have not entered; include it only where lawfully required.`] : [] };
}

/** Mark a locale profile as reviewed by the user. System defaults are copied into a user-owned version first. */
export function markLocaleRuleReviewed(userId: string, id: string, reviewedAt: string | null) {
  const r = getReadableLocaleRule(userId, id);
  const when = reviewedAt && !isNaN(Date.parse(reviewedAt)) ? new Date(reviewedAt).toISOString().slice(0, 10) : nowIso().slice(0, 10);
  if (r.userId === userId) {
    getDb().update(schema.localeRules).set({ verificationStatus: "user_reviewed", reviewedAt: when }).where(eq(schema.localeRules.id, id)).run();
    audit(userId, "locale_rule.reviewed", "locale_rule", id, { code: r.code });
    return getReadableLocaleRule(userId, id);
  }
  const { rule } = saveLocaleRule(userId, { code: r.code, name: r.name, rules: r.rules, sources: r.sources, acknowledgePersonalDataOverride: true });
  getDb().update(schema.localeRules).set({ verificationStatus: "user_reviewed", reviewedAt: when }).where(eq(schema.localeRules.id, rule.id)).run();
  audit(userId, "locale_rule.reviewed", "locale_rule", rule.id, { code: r.code });
  return getReadableLocaleRule(userId, rule.id);
}

/** Stop using the user's versions for a code (history is kept); the system default applies again. */
export function revertLocaleRule(userId: string, code: string) {
  getDb()
    .update(schema.localeRules)
    .set({ isActive: false })
    .where(and(eq(schema.localeRules.code, code.toUpperCase()), eq(schema.localeRules.userId, userId)))
    .run();
  audit(userId, "locale_rule.reverted", "locale_rule", null, { code });
  return getLocaleRule(userId, code);
}

export function verificationLabel(status: string): string {
  return status === "verified" ? "Verified" : status === "user_reviewed" ? "Reviewed by you" : "Unverified initial assumption";
}
