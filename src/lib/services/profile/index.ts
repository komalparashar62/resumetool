import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "../../db";
import { nowIso } from "../../util";
import { audit } from "../../audit";
import { experienceMonths } from "../../profile/rules";
import { getPreferences } from "../settings";
import { createRecord, listRecords } from "./records";
import { readPreferences } from "./preferences";
import { SUGGESTED_PROJECT_NAMES } from "./pure";
import type { RecordType } from "./schemas";

export * from "./records";
export * from "./preferences";
export { evidenceApprovalErrors, revalidateProjectEvidence } from "./integrity";

const PENDING_TYPES: RecordType[] = ["experiences", "education", "certifications", "skills", "projects", "evidence", "stories"];

/** Draft (not yet approved/rejected) profile records awaiting the user's explicit review. */
export function pendingApprovals(userId: string): { count: number; byType: Record<string, number> } {
  const db = getDb();
  const byType: Record<string, number> = {};
  let count = 0;
  for (const type of PENDING_TYPES) {
    const t = (schema as any)[type];
    const n = db
      .select({ id: t.id })
      .from(t)
      .where(and(eq(t.userId, userId), eq(t.status, "draft")))
      .all().length;
    byType[type] = n;
    count += n;
  }
  return { count, byType };
}

function countApproved(userId: string, t: any): number {
  return getDb()
    .select({ id: t.id })
    .from(t)
    .where(and(eq(t.userId, userId), eq(t.status, "approved")))
    .all().length;
}

/**
 * Deterministic profile completeness over six checks: personal details, ≥1 approved experience,
 * ≥1 approved evidence, approved skills, approved education, and career preferences.
 */
export function profileCompleteness(userId: string): { percent: number; missing: string[] } {
  const db = getDb();
  const profile = db.select().from(schema.profiles).where(eq(schema.profiles.userId, userId)).get();
  const prefs = db.select().from(schema.preferences).where(eq(schema.preferences.userId, userId)).get();
  const approvedEvidence = db
    .select({ id: schema.evidence.id, inv: schema.evidence.invalidatedReason })
    .from(schema.evidence)
    .where(and(eq(schema.evidence.userId, userId), eq(schema.evidence.status, "approved")))
    .all()
    .filter((e) => !e.inv).length;
  const checks: [boolean, string][] = [
    [!!(profile?.fullName && (profile.email || profile.phone)), "Personal details (name and an email or phone)"],
    [countApproved(userId, schema.experiences) > 0, "At least one approved experience"],
    [approvedEvidence > 0, "At least one approved evidence item"],
    [countApproved(userId, schema.skills) > 0, "Approved skills"],
    [countApproved(userId, schema.education) > 0, "Approved education"],
    [!!prefs && (prefs.targetRoles.length > 0 || prefs.countries.length > 0), "Career preferences (target roles or countries)"],
  ];
  const done = checks.filter(([ok]) => ok).length;
  return { percent: Math.round((done / checks.length) * 100), missing: checks.filter(([ok]) => !ok).map(([, label]) => label) };
}

/** Total experience from date intervals (overlaps merged). Reports roles excluded for missing dates. */
export function experienceSummary(userId: string) {
  const rows = listRecords(userId, "experiences").filter((e) => e.status !== "rejected");
  const approved = rows.filter((e) => e.status === "approved");
  const calc = (list: typeof rows) => {
    const r = experienceMonths(list.map((e) => ({ startDate: e.startDate, endDate: e.endDate, isCurrent: e.isCurrent })));
    const excludedRecords = list
      .filter((e) => experienceMonths([{ startDate: e.startDate, endDate: e.endDate, isCurrent: e.isCurrent }]).excluded > 0)
      .map((e) => ({ id: e.id, title: e.title, employer: e.employer, startDate: e.startDate, endDate: e.endDate }));
    return { months: r.months, years: r.years, excluded: r.excluded, excludedRecords, roles: list.length };
  };
  return { approved: calc(approved), includingDrafts: calc(rows) };
}

export function getPersonal(userId: string) {
  const p = getDb().select().from(schema.profiles).where(eq(schema.profiles.userId, userId)).get();
  return p ?? { userId, fullName: null, headline: null, email: null, phone: null, city: null, country: null, links: [], summary: null, updatedAt: null };
}

export function updatePersonal(userId: string, patch: Record<string, unknown>) {
  const values: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) values[k] = v;
  const db = getDb();
  const existing = db.select().from(schema.profiles).where(eq(schema.profiles.userId, userId)).get();
  const now = nowIso();
  if (existing) db.update(schema.profiles).set({ ...values, updatedAt: now }).where(eq(schema.profiles.userId, userId)).run();
  else db.insert(schema.profiles).values({ ...(values as any), userId, updatedAt: now }).run();
  audit(userId, "profile.personal.update", "profile", userId, { fields: Object.keys(values) });
  return getPersonal(userId);
}

export function profileOverview(userId: string) {
  return {
    personal: getPersonal(userId),
    completeness: profileCompleteness(userId),
    pending: pendingApprovals(userId),
    experience: experienceSummary(userId),
    preferences: readPreferences(userId),
    counts: Object.fromEntries(PENDING_TYPES.map((t) => [t, listRecords(userId, t).length])),
  };
}

/**
 * Optional onboarding seed: create DRAFT projects with only a name. Status, dates and every other field
 * are left empty for the user to fill in and confirm. Existing project names are skipped.
 */
export function seedSuggestedProjects(userId: string, names: string[] = SUGGESTED_PROJECT_NAMES) {
  const allowed = names.filter((n) => SUGGESTED_PROJECT_NAMES.includes(n));
  const existing = new Set(listRecords(userId, "projects", { includeArchived: true }).map((p) => String(p.name).toLowerCase()));
  const created = [];
  for (const name of allowed) {
    if (existing.has(name.toLowerCase())) continue;
    created.push(createRecord(userId, "projects", { name, skillNames: [], domains: [] }, { source: "seed", status: "draft", uncertainFields: ["projectStatus", "startDate", "endDate"] }));
  }
  return { created, skipped: allowed.length - created.length };
}

/** Full profile export (all statuses) as a JSON-serialisable object. */
export function exportProfile(userId: string) {
  const db = getDb();
  const byUser = <T extends { userId: any }>(t: T) => db.select().from(t as any).where(eq(t.userId, userId)).all();
  const prefs = getPreferences(userId);
  const documents = db
    .select({ id: schema.documents.id, filename: schema.documents.filename, mime: schema.documents.mime, size: schema.documents.size, category: schema.documents.category, evidenceId: schema.documents.evidenceId, createdAt: schema.documents.createdAt })
    .from(schema.documents)
    .where(and(eq(schema.documents.userId, userId), inArray(schema.documents.category, ["resume", "evidence", "certificate"])))
    .all();
  return {
    format: "careeros-profile-export",
    version: 1,
    exportedAt: nowIso(),
    personal: getPersonal(userId),
    preferences: { ...readPreferences(userId), uiLocale: prefs.uiLocale },
    experiences: byUser(schema.experiences),
    education: byUser(schema.education),
    certifications: byUser(schema.certifications),
    skills: byUser(schema.skills),
    projects: byUser(schema.projects),
    evidence: byUser(schema.evidence),
    evidenceRevisions: byUser(schema.evidenceRevisions),
    stories: byUser(schema.stories),
    miningQuestions: byUser(schema.miningQuestions),
    imports: db
      .select({ id: schema.profileImports.id, filename: schema.profileImports.filename, status: schema.profileImports.status, rawText: schema.profileImports.rawText, warnings: schema.profileImports.warnings, createdAt: schema.profileImports.createdAt })
      .from(schema.profileImports)
      .where(eq(schema.profileImports.userId, userId))
      .all(),
    documents,
  };
}

/** Draft items for the review screen, grouped by type (archived/rejected excluded). */
export function reviewQueue(userId: string) {
  const out: Record<string, unknown[]> = {};
  for (const t of PENDING_TYPES) out[t] = listRecords(userId, t, { status: "draft" });
  return out;
}

export function rejectedCount(userId: string): number {
  const db = getDb();
  return PENDING_TYPES.reduce((s, type) => {
    const t = (schema as any)[type];
    return s + db.select({ id: t.id }).from(t).where(and(eq(t.userId, userId), eq(t.status, "rejected"))).all().length;
  }, 0);
}

