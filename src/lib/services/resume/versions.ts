import "server-only";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "../../db";
import type { ResumeContent } from "../../db/schema";
import { latestEvidenceRevisionIds } from "../context";
import { getOwned } from "../ownership";
import { newId, nowIso, uniq } from "../../util";
import { badRequest, conflict } from "../../errors";
import { audit } from "../../audit";
import { deleteUserFile } from "../../files";
import { checkResumeContent } from "../../resume/claims";
import { diffResumes } from "../../resume/diff";
import type { ResumeDiff, ResumeWarning } from "../../resume/types";
import { allEntries } from "../../resume/text";
import { assembleContact, loadFacts, relocalizeContent } from "./facts";
import { getLocaleRule, getReadableLocaleRule, type LocaleRule } from "./locale";
import { TEMPLATE_ID } from "./render";

export type ResumeVersion = typeof schema.resumeVersions.$inferSelect;

export const LOCALE_UNCONFIRMED = "Confirm the job location before country-specific export";

/** All approved record ids cited anywhere in the content. */
export function citedIds(content: ResumeContent): string[] {
  return uniq(allEntries(content).flatMap((x) => x.entry.evidenceIds));
}

export function previousVersion(userId: string, jobId: string | null): ResumeVersion | undefined {
  return getDb()
    .select()
    .from(schema.resumeVersions)
    .where(and(eq(schema.resumeVersions.userId, userId), jobId ? eq(schema.resumeVersions.jobId, jobId) : isNull(schema.resumeVersions.jobId)))
    .orderBy(desc(schema.resumeVersions.version), desc(schema.resumeVersions.createdAt))
    .get();
}

/** Locale warning for job resumes whose location is not confirmed. */
export function localeWarnings(job: typeof schema.jobs.$inferSelect | null): ResumeWarning[] {
  if (job && !job.locationConfirmed) return [{ code: "locale_unconfirmed", message: `${LOCALE_UNCONFIRMED}. Using the generic safe profile until then.` }];
  return [];
}

export function computeWarnings(userId: string, content: ResumeContent, extra: ResumeWarning[] = []): ResumeWarning[] {
  const { index } = loadFacts(userId);
  return [...extra, ...checkResumeContent(content, index)];
}

export interface InsertVersionInput {
  jobId: string | null;
  parentVersionId: string | null;
  name: string;
  rule: LocaleRule;
  content: ResumeContent;
  source: "generated" | "manual" | "restored" | "regenerated" | "locale_change";
  analysisVersionId?: string | null;
  model?: string | null;
  promptVersion?: string | null;
  warnings: ResumeWarning[];
  diffBase?: ResumeVersion | null;
}

/** Insert a new immutable resume version (draft). Version numbers are per job (or per base-resume line). */
export function insertVersion(userId: string, input: InsertVersionInput): ResumeVersion {
  const db = getDb();
  const prev = previousVersion(userId, input.jobId);
  const base = input.diffBase === undefined ? (prev ?? null) : input.diffBase;
  const diff: ResumeDiff = diffResumes(base?.content ?? null, input.content, base?.id ?? null);
  const ids = citedIds(input.content);
  const evidenceIdSet = new Set(db.select({ id: schema.evidence.id }).from(schema.evidence).where(eq(schema.evidence.userId, userId)).all().map((r) => r.id));
  const evidenceIds = ids.filter((id) => evidenceIdSet.has(id));
  const id = newId();
  const now = nowIso();
  db.insert(schema.resumeVersions)
    .values({
      id,
      userId,
      jobId: input.jobId,
      parentVersionId: input.parentVersionId,
      version: (prev?.version ?? 0) + 1,
      name: input.name.slice(0, 200),
      localeCode: input.rule.code,
      localeRuleId: input.rule.id,
      localeRuleVersion: input.rule.version,
      templateId: TEMPLATE_ID,
      status: "draft",
      content: input.content,
      diff,
      warnings: dedupeWarnings(input.warnings),
      source: input.source,
      analysisVersionId: input.analysisVersionId ?? null,
      evidenceIds: ids,
      evidenceRevisionIds: latestEvidenceRevisionIds(userId, evidenceIds),
      model: input.model ?? null,
      promptVersion: input.promptVersion ?? null,
      stale: false,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  audit(userId, `resume.${input.source}`, "resume_version", id, { jobId: input.jobId, locale: input.rule.code, parentVersionId: input.parentVersionId });
  return getOwned(schema.resumeVersions, id, userId, "Resume version");
}

function dedupeWarnings(ws: ResumeWarning[]): ResumeWarning[] {
  const seen = new Set<string>();
  return ws.filter((w) => {
    const k = `${w.code}|${w.entryId ?? ""}|${w.message}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function ruleForVersion(userId: string, v: ResumeVersion): LocaleRule {
  if (v.localeRuleId) {
    try {
      return getReadableLocaleRule(userId, v.localeRuleId);
    } catch {}
  }
  return getLocaleRule(userId, v.localeCode);
}

function jobFor(userId: string, jobId: string | null) {
  return jobId ? getOwned(schema.jobs, jobId, userId, "Job") : null;
}

// ───────────────────────── Content validation ─────────────────────────

const EntrySchema = z.object({
  id: z.string().min(1).max(64),
  text: z.string().max(2000),
  evidenceIds: z.array(z.string().max(64)).max(30),
  requirementIds: z.array(z.string().max(64)).max(30),
  manual: z.boolean().optional(),
});
const ItemSchema = z.object({
  id: z.string().min(1).max(64),
  heading: z.string().max(300),
  subheading: z.string().max(300).nullable().optional(),
  dates: z.string().max(100).nullable().optional(),
  sourceId: z.string().max(64).nullable().optional(),
  entries: z.array(EntrySchema).max(60),
});
export const ContentSchema = z.object({
  contact: z.object({
    name: z.string().max(200),
    email: z.string().max(200).nullable(),
    phone: z.string().max(60).nullable(),
    location: z.string().max(200).nullable(),
    links: z.array(z.object({ label: z.string().max(100), url: z.string().max(500) })).max(8),
  }),
  sections: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        type: z.enum(["contact", "summary", "skills", "experience", "projects", "education", "certifications", "custom"]),
        title: z.string().min(1).max(100),
        items: z.array(ItemSchema).max(40),
      }),
    )
    .max(20),
});

/**
 * Manual edit → new version (parentVersionId, source "manual"). Changed or new entries are marked manual so
 * regeneration never overwrites them silently. Submitted versions are immutable.
 */
export function saveResumeRevision(userId: string, resumeVersionId: string, content: ResumeContent): ResumeVersion {
  const base = getOwned(schema.resumeVersions, resumeVersionId, userId, "Resume version");
  if (base.status === "submitted") throw conflict("This resume version was submitted and is immutable. Restore it as a new draft to edit.");
  const parsed = ContentSchema.parse(content) as ResumeContent;
  const before = new Map(allEntries(base.content).map((x) => [x.entry.id, x.entry]));
  for (const s of parsed.sections)
    for (const i of s.items)
      for (const e of i.entries) {
        const old = before.get(e.id);
        if (!old || old.text.trim() !== e.text.trim()) e.manual = true;
      }
  const job = jobFor(userId, base.jobId);
  const rule = ruleForVersion(userId, base);
  const warnings = computeWarnings(userId, parsed, [...localeWarnings(job), ...base.warnings.filter((w) => w.code.startsWith("contact_"))]);
  return insertVersion(userId, { jobId: base.jobId, parentVersionId: base.id, name: base.name, rule, content: parsed, source: "manual", analysisVersionId: base.analysisVersionId, model: base.model, promptVersion: base.promptVersion, warnings, diffBase: base });
}

/** Locale change → new draft version: contact re-assembled, standard headings relabelled, dates reformatted. */
export function changeLocale(userId: string, resumeVersionId: string, localeCode: string): ResumeVersion {
  const base = getOwned(schema.resumeVersions, resumeVersionId, userId, "Resume version");
  const job = jobFor(userId, base.jobId);
  const fromRule = ruleForVersion(userId, base);
  const rule = getLocaleRule(userId, localeCode);
  if (rule.code !== localeCode.toUpperCase()) throw badRequest(`Unknown locale ${localeCode}`);
  const { ctx } = loadFacts(userId);
  const { contact, warnings: contactWarnings } = assembleContact(userId, rule.rules);
  const content: ResumeContent = { ...relocalizeContent(base.content, fromRule.rules, rule.rules, ctx), contact };
  const extra: ResumeWarning[] = [...localeWarnings(job), ...contactWarnings];
  if (fromRule.rules.spelling !== rule.rules.spelling && rule.rules.spelling !== "other")
    extra.push({ code: "spelling_review", message: `Text keeps its previous spelling; regenerate sections or edit to apply ${rule.rules.spelling} spelling. Names, degrees and titles are never translated.` });
  return insertVersion(userId, { jobId: base.jobId, parentVersionId: base.id, name: base.name, rule, content, source: "locale_change", analysisVersionId: base.analysisVersionId, model: base.model, promptVersion: base.promptVersion, warnings: computeWarnings(userId, content, extra), diffBase: base });
}

/** Restore any version (including submitted) as a new draft. */
export function restoreResumeVersion(userId: string, resumeVersionId: string): ResumeVersion {
  const base = getOwned(schema.resumeVersions, resumeVersionId, userId, "Resume version");
  const job = jobFor(userId, base.jobId);
  const rule = ruleForVersion(userId, base);
  const content = structuredClone(base.content);
  return insertVersion(userId, { jobId: base.jobId, parentVersionId: base.id, name: base.name, rule, content, source: "restored", analysisVersionId: base.analysisVersionId, model: base.model, promptVersion: base.promptVersion, warnings: computeWarnings(userId, content, localeWarnings(job)) });
}

/**
 * Mark ready (user approval). Validated versions become ready directly; unvalidated ones need a typed
 * manual-exception label which is stored with the version.
 */
export function markResumeReady(userId: string, resumeVersionId: string, manualException?: string | null): ResumeVersion {
  const v = getOwned(schema.resumeVersions, resumeVersionId, userId, "Resume version");
  if (v.status === "submitted") throw conflict("This version was already submitted.");
  if (v.status === "ready") return v;
  const label = manualException?.trim() || null;
  if (v.status !== "validated" && (!label || label.length < 5)) throw badRequest("This version is not validated. Type a manual-exception label (at least 5 characters) explaining why it is ready anyway.");
  const now = nowIso();
  getDb()
    .update(schema.resumeVersions)
    .set({ status: "ready", manualException: v.status === "validated" ? null : label, approvedAt: now, updatedAt: now })
    .where(eq(schema.resumeVersions.id, v.id))
    .run();
  audit(userId, "resume.ready", "resume_version", v.id, { manualException: v.status !== "validated" });
  return getOwned(schema.resumeVersions, v.id, userId, "Resume version");
}

export function deletionImpact(userId: string, resumeVersionId: string) {
  const v = getOwned(schema.resumeVersions, resumeVersionId, userId, "Resume version");
  const db = getDb();
  const exports = db.select().from(schema.resumeExports).where(and(eq(schema.resumeExports.userId, userId), eq(schema.resumeExports.resumeVersionId, v.id))).all();
  const apps = db
    .select({ id: schema.applications.id })
    .from(schema.applications)
    .where(and(eq(schema.applications.userId, userId), eq(schema.applications.submittedResumeVersionId, v.id)))
    .all();
  const reviews = db.select({ id: schema.resumeReviews.id }).from(schema.resumeReviews).where(and(eq(schema.resumeReviews.userId, userId), eq(schema.resumeReviews.resumeVersionId, v.id))).all();
  return { version: v, exports: exports.length, reviews: reviews.length, applications: apps.length, submitted: v.status === "submitted", exportRows: exports };
}

/** Delete a version and its export files (privacy requests override retention). Requires explicit confirmation. */
export function deleteResumeVersion(userId: string, resumeVersionId: string, confirm: boolean) {
  const impact = deletionImpact(userId, resumeVersionId);
  const { exportRows, version, ...summary } = impact;
  if (!confirm) throw conflict("Confirm deletion", { impact: summary });
  for (const e of exportRows) deleteUserFile(e.filePath);
  getDb().delete(schema.resumeVersions).where(and(eq(schema.resumeVersions.id, version.id), eq(schema.resumeVersions.userId, userId))).run();
  audit(userId, "resume.deleted", "resume_version", version.id, { exports: summary.exports, submitted: summary.submitted });
  return { deleted: true, impact: summary };
}

export function compareResumeVersions(userId: string, a: string, b: string): ResumeDiff {
  const va = getOwned(schema.resumeVersions, a, userId, "Resume version");
  const vb = getOwned(schema.resumeVersions, b, userId, "Resume version");
  return diffResumes(va.content, vb.content, va.id);
}

export function listJobResumes(userId: string, jobId: string) {
  getOwned(schema.jobs, jobId, userId, "Job");
  return getDb()
    .select()
    .from(schema.resumeVersions)
    .where(and(eq(schema.resumeVersions.userId, userId), eq(schema.resumeVersions.jobId, jobId)))
    .orderBy(desc(schema.resumeVersions.version), desc(schema.resumeVersions.createdAt))
    .all();
}
