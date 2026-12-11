import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "../../db";
import type { MatchState } from "../../db/schema";
import { badRequest } from "../../errors";
import { newId, nowIso } from "../../util";
import { normalizeTerm } from "../../scoring/keywords";
import { locateQuote } from "../../scoring/spans";
import { LOCALE_CODES } from "../../seed/locales";
import { audit } from "../../audit";
import { findOrCreateCompany } from "../companies";
import { markJobChanged } from "../stale";
import { getOwned } from "../ownership";
import { currentJdVersion, findJobDuplicates, type Job, type Requirement } from "./intake";
import { listRequirementsForVersion, markAnalysesStale, REQUIREMENT_CATEGORIES, MANDATORY_STATES, PRIORITIES } from "./extract";
import { latestAnalysis, rescoreJob, type EligibilityRow } from "./analyse";
import { eligibilityKey, splitLocations, type JobMetaExt, type MatchBase } from "./pure";

export interface FactRef {
  id: string;
  type: "evidence" | "experience" | "project" | "skill" | "education" | "certification";
  text: string;
  status: string;
}

/** Resolve fact IDs (evidence, experience, project, skill, education, certification) to display text, scoped to the user. */
export function describeFacts(userId: string, ids: string[]): Map<string, FactRef> {
  const out = new Map<string, FactRef>();
  const uniq = [...new Set(ids)].filter(Boolean);
  if (!uniq.length) return out;
  const db = getDb();
  for (const e of db.select().from(schema.evidence).where(and(eq(schema.evidence.userId, userId), inArray(schema.evidence.id, uniq))).all()) out.set(e.id, { id: e.id, type: "evidence", text: e.claim, status: e.status });
  for (const e of db.select().from(schema.experiences).where(and(eq(schema.experiences.userId, userId), inArray(schema.experiences.id, uniq))).all()) out.set(e.id, { id: e.id, type: "experience", text: `${e.title} at ${e.employer}`, status: e.status });
  for (const p of db.select().from(schema.projects).where(and(eq(schema.projects.userId, userId), inArray(schema.projects.id, uniq))).all()) out.set(p.id, { id: p.id, type: "project", text: p.name, status: p.status });
  for (const s of db.select().from(schema.skills).where(and(eq(schema.skills.userId, userId), inArray(schema.skills.id, uniq))).all()) out.set(s.id, { id: s.id, type: "skill", text: `Skill: ${s.name}`, status: s.status });
  for (const e of db.select().from(schema.education).where(and(eq(schema.education.userId, userId), inArray(schema.education.id, uniq))).all()) out.set(e.id, { id: e.id, type: "education", text: [e.degree, e.field, e.institution].filter(Boolean).join(", "), status: e.status });
  for (const c of db.select().from(schema.certifications).where(and(eq(schema.certifications.userId, userId), inArray(schema.certifications.id, uniq))).all()) out.set(c.id, { id: c.id, type: "certification", text: c.name, status: c.status });
  return out;
}

/** Approved evidence the user can attach to a manual match (for the requirement panel). */
export function listApprovedFacts(userId: string): FactRef[] {
  const db = getDb();
  const approved = <T extends { userId: any; status: any }>(t: T) => and(eq(t.userId, userId), eq(t.status, "approved"));
  return [
    ...db.select().from(schema.evidence).where(approved(schema.evidence)).all().filter((e) => !e.invalidatedReason).map((e) => ({ id: e.id, type: "evidence" as const, text: e.claim, status: e.status })),
    ...db.select().from(schema.skills).where(approved(schema.skills)).all().map((s) => ({ id: s.id, type: "skill" as const, text: `Skill: ${s.name}`, status: s.status })),
    ...db.select().from(schema.education).where(approved(schema.education)).all().map((e) => ({ id: e.id, type: "education" as const, text: [e.degree, e.field, e.institution].filter(Boolean).join(", "), status: e.status })),
    ...db.select().from(schema.certifications).where(approved(schema.certifications)).all().map((c) => ({ id: c.id, type: "certification" as const, text: c.name, status: c.status })),
  ];
}

export interface JobListItem {
  id: string;
  title: string;
  companyName: string | null;
  locationText: string | null;
  locationConfirmed: boolean;
  status: string;
  analysisStatus: string;
  resumeStatus: string;
  researchStatus: string;
  prepStatus: string;
  archived: boolean;
  duplicateDecision: string | null;
  updatedAt: string;
  createdAt: string;
  analysis: { version: number; fitScore: number | null; assessmentCoverage: number | null; keywordCoverage: number | null; recommendation: string | null; stale: boolean } | null;
}

export function listJobs(userId: string, opts: { q?: string | null; status?: string | null; includeArchived?: boolean } = {}): JobListItem[] {
  const db = getDb();
  let jobs = db.select().from(schema.jobs).where(eq(schema.jobs.userId, userId)).orderBy(desc(schema.jobs.updatedAt)).all();
  if (!opts.includeArchived) jobs = jobs.filter((j) => !j.archivedAt);
  if (opts.status) jobs = jobs.filter((j) => j.status === opts.status);
  const q = opts.q?.trim().toLowerCase();
  if (q) jobs = jobs.filter((j) => [j.title, j.companyName, j.locationText].some((s) => s?.toLowerCase().includes(q)));
  const analyses = jobs.length
    ? db
        .select({ jobId: schema.analysisVersions.jobId, version: schema.analysisVersions.version, fitScore: schema.analysisVersions.fitScore, assessmentCoverage: schema.analysisVersions.assessmentCoverage, keywordCoverage: schema.analysisVersions.keywordCoverage, recommendation: schema.analysisVersions.recommendation, stale: schema.analysisVersions.stale })
        .from(schema.analysisVersions)
        .where(and(eq(schema.analysisVersions.userId, userId), inArray(schema.analysisVersions.jobId, jobs.map((j) => j.id))))
        .all()
    : [];
  const latest = new Map<string, (typeof analyses)[number]>();
  for (const a of analyses) if (!latest.has(a.jobId) || latest.get(a.jobId)!.version < a.version) latest.set(a.jobId, a);
  return jobs.map((j) => {
    const a = latest.get(j.id);
    return {
      id: j.id,
      title: j.title,
      companyName: j.companyName,
      locationText: j.locationText,
      locationConfirmed: j.locationConfirmed,
      status: j.status,
      analysisStatus: j.analysisStatus,
      resumeStatus: j.resumeStatus,
      researchStatus: j.researchStatus,
      prepStatus: j.prepStatus,
      archived: !!j.archivedAt,
      duplicateDecision: j.duplicateDecision,
      updatedAt: j.updatedAt,
      createdAt: j.createdAt,
      analysis: a ? { version: a.version, fitScore: a.fitScore, assessmentCoverage: a.assessmentCoverage, keywordCoverage: a.keywordCoverage?.percent ?? null, recommendation: a.recommendation, stale: a.stale } : null,
    };
  });
}

/** Everything the job workspace needs: job, JD versions, requirements, latest analysis + matches with evidence text, history. */
export function getJobWorkspace(userId: string, jobId: string) {
  const job = getOwned(schema.jobs, jobId, userId, "Job");
  const db = getDb();
  const jdVersions = db
    .select({ id: schema.jdVersions.id, version: schema.jdVersions.version, sourceUrl: schema.jdVersions.sourceUrl, retrievedAt: schema.jdVersions.retrievedAt, contentHash: schema.jdVersions.contentHash, language: schema.jdVersions.language, createdAt: schema.jdVersions.createdAt })
    .from(schema.jdVersions)
    .where(and(eq(schema.jdVersions.userId, userId), eq(schema.jdVersions.jobId, jobId)))
    .orderBy(desc(schema.jdVersions.version))
    .all();
  const jdVersion = jdVersions.length ? currentJdVersion(userId, job) : null;
  const requirements = jdVersion ? listRequirementsForVersion(userId, jdVersion.id) : [];
  const history = db
    .select()
    .from(schema.analysisVersions)
    .where(and(eq(schema.analysisVersions.userId, userId), eq(schema.analysisVersions.jobId, jobId)))
    .orderBy(desc(schema.analysisVersions.version))
    .all();
  const latest = history[0] ?? null;
  let analysis = null as null | (typeof history[number] & { matches: (typeof schema.matches.$inferSelect & { evidence: FactRef[] })[]; facts: FactRef[] });
  if (latest) {
    const ms = db.select().from(schema.matches).where(and(eq(schema.matches.userId, userId), eq(schema.matches.analysisVersionId, latest.id))).all();
    const facts = describeFacts(userId, [...ms.flatMap((m) => m.evidenceIds), ...latest.eligibility.flatMap((e) => e.evidenceIds)]);
    analysis = {
      ...latest,
      matches: ms.map((m) => ({ ...m, evidence: m.evidenceIds.map((id) => facts.get(id)).filter((f): f is FactRef => !!f) })),
      facts: [...facts.values()],
    };
  }
  const versionOf = new Map(jdVersions.map((v) => [v.id, v.version]));
  const analysisHistory = history.map((h) => ({
    id: h.id,
    version: h.version,
    jdVersion: versionOf.get(h.jdVersionId) ?? null,
    createdAt: h.createdAt,
    fitScore: h.fitScore,
    assessmentCoverage: h.assessmentCoverage,
    keywordCoverage: h.keywordCoverage?.percent ?? null,
    recommendation: h.recommendation,
    model: h.model,
    promptVersion: h.promptVersion,
    kind: ((h.config as Record<string, unknown>)?.kind as string) ?? null,
    stale: h.stale,
  }));
  return { job, jdVersion, jdVersions, requirements, analysis, analysisHistory, duplicates: job.duplicateDecision === "merged" ? [] : findJobDuplicates(userId, jobId) };
}

export interface JobPatch {
  title?: string;
  companyName?: string | null;
  workModel?: string | null;
  seniority?: string | null;
  language?: string | null;
  compensation?: string | null;
  deadline?: string | null;
  visaSponsorship?: string | null;
  archived?: boolean;
}

/** Edit job metadata. Edited title/company/etc. become user overrides that extraction will not overwrite. */
export function updateJob(userId: string, jobId: string, patch: JobPatch): Job {
  const job = getOwned(schema.jobs, jobId, userId, "Job");
  const meta = { ...((job.metadata ?? {}) as JobMetaExt) };
  const ov = { ...(meta.userOverrides ?? {}) };
  const now = nowIso();
  const set: Partial<typeof schema.jobs.$inferInsert> = { updatedAt: now };
  if (patch.title !== undefined) {
    const t = patch.title.trim();
    if (!t) throw badRequest("Title cannot be empty");
    set.title = t;
    ov.title = true;
  }
  if (patch.companyName !== undefined) {
    const c = patch.companyName?.trim() || null;
    if (c) {
      const co = findOrCreateCompany(userId, c);
      set.companyId = co.id;
      set.companyName = co.name;
    } else {
      set.companyId = null;
      set.companyName = null;
    }
    ov.company = true;
  }
  if (patch.workModel !== undefined) {
    set.workModel = patch.workModel || null;
    ov.workModel = true;
  }
  if (patch.seniority !== undefined) {
    set.seniority = patch.seniority || null;
    ov.seniority = true;
  }
  if (patch.language !== undefined) {
    set.language = patch.language || null;
    ov.language = true;
  }
  if (patch.compensation !== undefined) meta.compensation = patch.compensation || null;
  if (patch.deadline !== undefined) meta.deadline = patch.deadline || null;
  if (patch.visaSponsorship !== undefined) meta.visaSponsorship = patch.visaSponsorship || null;
  if (patch.archived !== undefined) set.archivedAt = patch.archived ? (job.archivedAt ?? now) : null;
  meta.userOverrides = ov;
  set.metadata = meta;
  getDb().update(schema.jobs).set(set).where(eq(schema.jobs.id, jobId)).run();
  audit(userId, patch.archived === true ? "job_archived" : patch.archived === false ? "job_unarchived" : "job_updated", "job", jobId, { fields: Object.keys(patch) });
  return getOwned(schema.jobs, jobId, userId, "Job");
}

/** Permanently delete a job and its dependent records (explicit user action with confirmation in the UI). */
export function deleteJob(userId: string, jobId: string) {
  getOwned(schema.jobs, jobId, userId, "Job");
  getDb().delete(schema.jobs).where(and(eq(schema.jobs.id, jobId), eq(schema.jobs.userId, userId))).run();
  audit(userId, "job_deleted", "job", jobId, {});
  return { ok: true };
}

/**
 * Confirm the target location (required before country-specific export). countryCode is a locale code or
 * "GENERIC"/null for a generic draft. A change to the confirmed location marks dependent outputs stale.
 */
export function confirmLocation(userId: string, jobId: string, input: { locationText: string; countryCode: string | null }): Job {
  const job = getOwned(schema.jobs, jobId, userId, "Job");
  const text = input.locationText.trim();
  if (!text) throw badRequest("Enter or pick the location you are applying for.");
  const code = input.countryCode && input.countryCode !== "GENERIC" ? input.countryCode.toUpperCase() : input.countryCode === "GENERIC" ? "GENERIC" : null;
  if (code && !LOCALE_CODES.includes(code)) throw badRequest(`Unknown country profile ${code}. Choose one of ${LOCALE_CODES.join(", ")}.`);
  const changed = !job.locationConfirmed || job.locationText !== text || (job.countryCode ?? null) !== code;
  const meta = { ...((job.metadata ?? {}) as JobMetaExt) };
  meta.userOverrides = { ...(meta.userOverrides ?? {}), location: true };
  const locations = job.locations.length ? job.locations : splitLocations(text);
  getDb()
    .update(schema.jobs)
    .set({ locationText: text, locations, countryCode: code, locationConfirmed: true, metadata: meta, updatedAt: nowIso() })
    .where(eq(schema.jobs.id, jobId))
    .run();
  // Eligibility, preference fit and country-specific drafts depend on the confirmed location.
  if (changed) markJobChanged(userId, jobId);
  audit(userId, "job_location_confirmed", "job", jobId, { countryCode: code });
  return getOwned(schema.jobs, jobId, userId, "Job");
}

// ───────────────────────────── Requirements ─────────────────────────────

export interface RequirementInput {
  term: string;
  quote?: string | null;
  spanStart?: number | null;
  spanEnd?: number | null;
  category: (typeof REQUIREMENT_CATEGORIES)[number];
  mandatoryState: (typeof MANDATORY_STATES)[number];
  priority?: (typeof PRIORITIES)[number];
  critical?: boolean;
  isHardCondition?: boolean;
  rationale?: string | null;
}

/** Add a requirement manually (selected JD text or typed). Works without AI. */
export function addRequirement(userId: string, jobId: string, input: RequirementInput): Requirement {
  const job = getOwned(schema.jobs, jobId, userId, "Job");
  const jdv = currentJdVersion(userId, job);
  const term = input.term.trim();
  if (!term) throw badRequest("Enter the requirement term.");
  let spanStart: number | null = null;
  let spanEnd: number | null = null;
  let quote = input.quote?.trim() || null;
  if (input.spanStart != null && input.spanEnd != null) {
    if (!(Number.isInteger(input.spanStart) && Number.isInteger(input.spanEnd) && input.spanStart >= 0 && input.spanEnd <= jdv.rawText.length && input.spanEnd > input.spanStart)) throw badRequest("The selected text range is outside the job description.");
    spanStart = input.spanStart;
    spanEnd = input.spanEnd;
    quote = jdv.rawText.slice(spanStart, spanEnd);
  } else if (quote) {
    const s = locateQuote(jdv.rawText, quote);
    if (s) {
      spanStart = s.start;
      spanEnd = s.end;
      quote = jdv.rawText.slice(s.start, s.end);
    }
  }
  const now = nowIso();
  const id = newId();
  getDb()
    .insert(schema.requirements)
    .values({
      id,
      userId,
      jobId,
      jdVersionId: jdv.id,
      spanStart,
      spanEnd,
      quote,
      term,
      normalizedTerm: normalizeTerm(term),
      category: input.category,
      mandatoryState: input.mandatoryState,
      priority: input.priority ?? "medium",
      critical: !!input.critical,
      isHardCondition: !!input.isHardCondition,
      rationale: input.rationale?.trim() || "Added manually.",
      dedupKey: normalizeTerm(term) || id,
      origin: "user",
      userCorrected: true,
      excluded: false,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  markAnalysesStale(userId, jobId);
  audit(userId, "requirement_added", "requirement", id, { jobId });
  return getOwned(schema.requirements, id, userId, "Requirement");
}

export interface RequirementPatch {
  term?: string;
  category?: (typeof REQUIREMENT_CATEGORIES)[number];
  mandatoryState?: (typeof MANDATORY_STATES)[number];
  priority?: (typeof PRIORITIES)[number];
  critical?: boolean;
  isHardCondition?: boolean;
  excluded?: boolean;
}

/** Correct a requirement's classification. Corrections are preserved across re-extraction and rerun matching. */
export function updateRequirement(userId: string, jobId: string, requirementId: string, patch: RequirementPatch): Requirement {
  const req = getOwned(schema.requirements, requirementId, userId, "Requirement");
  if (req.jobId !== jobId) throw badRequest("Requirement does not belong to this job");
  const set: Partial<typeof schema.requirements.$inferInsert> = { userCorrected: true, updatedAt: nowIso() };
  if (patch.term !== undefined) {
    const t = patch.term.trim();
    if (!t) throw badRequest("Term cannot be empty");
    set.term = t;
    set.normalizedTerm = normalizeTerm(t);
  }
  for (const k of ["category", "mandatoryState", "priority", "critical", "isHardCondition", "excluded"] as const) if (patch[k] !== undefined) (set as Record<string, unknown>)[k] = patch[k];
  getDb().update(schema.requirements).set(set).where(eq(schema.requirements.id, requirementId)).run();
  markAnalysesStale(userId, jobId);
  audit(userId, "requirement_corrected", "requirement", requirementId, { jobId, fields: Object.keys(patch) });
  return getOwned(schema.requirements, requirementId, userId, "Requirement");
}

// ───────────────────────────── Overrides ─────────────────────────────

function assertApprovedFacts(userId: string, ids: string[]) {
  if (!ids.length) return;
  const facts = describeFacts(userId, ids);
  const bad = ids.filter((id) => facts.get(id)?.status !== "approved");
  if (bad.length) throw badRequest("Only your approved evidence can be linked to a requirement.", { invalid: bad });
}

/**
 * Manually set (or clear with state null) a requirement's match state. Stored by dedupKey so it survives
 * "Rerun matching" and new JD versions; scores are recalculated deterministically (new analysis version).
 */
export function overrideMatch(userId: string, jobId: string, input: { requirementId: string; state: MatchState | null; evidenceIds?: string[]; rationale?: string | null }) {
  const job = getOwned(schema.jobs, jobId, userId, "Job");
  const req = getOwned(schema.requirements, input.requirementId, userId, "Requirement");
  if (req.jobId !== jobId) throw badRequest("Requirement does not belong to this job");
  const evidenceIds = [...new Set(input.evidenceIds ?? [])];
  assertApprovedFacts(userId, evidenceIds);
  const meta = { ...((job.metadata ?? {}) as JobMetaExt) };
  const overrides = { ...(meta.matchOverrides ?? {}) };
  const existing = overrides[req.dedupKey];
  let restore: Record<string, MatchBase> | undefined;
  if (input.state === null) {
    if (existing?.base) restore = { [req.id]: existing.base };
    delete overrides[req.dedupKey];
  } else {
    let base = existing?.base ?? null;
    if (!existing) {
      const latest = latestAnalysis(userId, jobId);
      const m = latest ? getDb().select().from(schema.matches).where(and(eq(schema.matches.analysisVersionId, latest.id), eq(schema.matches.requirementId, req.id))).get() : null;
      if (m && !m.userOverride) base = { state: m.state, evidenceIds: m.evidenceIds, rationale: m.rationale, gapType: m.gapType };
    }
    overrides[req.dedupKey] = { state: input.state, evidenceIds, rationale: input.rationale?.trim() || null, at: nowIso(), base };
  }
  meta.matchOverrides = overrides;
  getDb().update(schema.jobs).set({ metadata: meta, updatedAt: nowIso() }).where(eq(schema.jobs.id, jobId)).run();
  audit(userId, input.state === null ? "match_override_cleared" : "match_override", "requirement", req.id, { jobId, state: input.state });
  return rescoreJob(userId, jobId, { restore });
}

/** Manually override an eligibility item (logged). State null clears the override. Recalculates the recommendation. */
export function overrideEligibility(userId: string, jobId: string, input: { requirementId: string | null; condition: string; state: EligibilityRow["state"] | null; note?: string | null }) {
  const job = getOwned(schema.jobs, jobId, userId, "Job");
  let dedupKey: string | null = null;
  if (input.requirementId) {
    const req = getOwned(schema.requirements, input.requirementId, userId, "Requirement");
    if (req.jobId !== jobId) throw badRequest("Requirement does not belong to this job");
    dedupKey = req.dedupKey;
  }
  if (!input.condition.trim()) throw badRequest("Condition is required");
  const key = eligibilityKey({ requirementDedupKey: dedupKey, condition: input.condition });
  const meta = { ...((job.metadata ?? {}) as JobMetaExt) };
  const ovs = { ...(meta.eligibilityOverrides ?? {}) };
  if (input.state === null) delete ovs[key];
  else ovs[key] = { state: input.state, note: input.note?.trim() || null, at: nowIso() };
  meta.eligibilityOverrides = ovs;
  getDb().update(schema.jobs).set({ metadata: meta, updatedAt: nowIso() }).where(eq(schema.jobs.id, jobId)).run();
  audit(userId, input.state === null ? "eligibility_override_cleared" : "eligibility_override", "job", jobId, { key, state: input.state, note: input.note ?? null });
  return rescoreJob(userId, jobId);
}

/** JD versions with raw text (for the versions panel). */
export function listJdVersions(userId: string, jobId: string) {
  getOwned(schema.jobs, jobId, userId, "Job");
  return getDb()
    .select()
    .from(schema.jdVersions)
    .where(and(eq(schema.jdVersions.userId, userId), eq(schema.jdVersions.jobId, jobId)))
    .orderBy(asc(schema.jdVersions.version))
    .all();
}

export function getLatestAnalysisWithMatches(userId: string, jobId: string) {
  return getJobWorkspace(userId, jobId).analysis;
}
