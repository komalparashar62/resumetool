import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "../../db";
import type { EligibilityItem, MatchState, RedFlag } from "../../db/schema";
import { runStructured } from "../../ai/run";
import { system, untrusted } from "../../ai/prompts";
import { AppError, badRequest } from "../../errors";
import { newId, nowIso } from "../../util";
import { computeFit, recommend, type ScoringConfig } from "../../scoring/fit";
import { computeKeywordCoverage } from "../../scoring/keywords";
import { audit } from "../../audit";
import { IdMap, formatContextForPrompt, latestEvidenceRevisionIds, loadApprovedContext } from "../context";
import { autoAdvanceJobStatus, setJobTaskStatus } from "../jobStatus";
import { getOwned } from "../ownership";
import { getPreferences, getScoringConfig } from "../settings";
import { currentJdVersion, type AnalysisVersion, type Job, type JdVersion, type Requirement } from "./intake";
import { extractJob, listRequirementsForVersion } from "./extract";
import { computePreferenceFit, eligibilityKey, resumeContentToText, verifyRedFlags, type JobMetaExt, type MatchBase } from "./pure";

export const MATCH_PROMPT_VERSION = "jd_match@1";
export const RESCORE_PROMPT_VERSION = "jd_rescore@1";
const FACT_PREFIXES = ["EV", "EX", "PR", "SK", "ED", "CE"];
const ELIG_TYPES = ["experience", "location", "work_authorisation", "language", "licence", "other"] as const;

export const MatchSchema = z.object({
  matches: z.array(
    z.object({
      requirement_id: z.string(),
      state: z.enum(["supported", "partial", "none", "unknown", "contradicted"]),
      evidence_ids: z.array(z.string()),
      rationale: z.string(),
      gap_type: z.enum(["missing_skill", "missing_documentation"]).nullable(),
    }),
  ),
  eligibility: z.array(
    z.object({
      requirement_id: z.string().nullable(),
      condition: z.string(),
      type: z.enum(ELIG_TYPES),
      state: z.enum(["meets", "does_not_meet", "unknown", "not_applicable"]),
      non_negotiable: z.boolean(),
      evidence_ids: z.array(z.string()),
      explanation: z.string(),
    }),
  ),
  red_flags: z.array(z.object({ text: z.string(), quote: z.string().nullable(), kind: z.enum(["explicit", "interpretation"]), explanation: z.string() })),
  strengths: z.array(z.string()),
  gaps: z.array(z.string()),
  unknowns: z.array(z.string()),
});
export type MatchOutput = z.infer<typeof MatchSchema>;

const MATCH_TASK = `Match each job requirement (aliases R1, R2, …) against the APPROVED career facts (aliases EV, EX, PR, SK, ED, CE).
For every requirement return one item:
- state: "supported" (facts clearly demonstrate it, exact or semantic equivalence), "partial" (related or weaker evidence), "none" (no supporting fact), "unknown" (cannot be assessed from the facts, e.g. personal circumstances), "contradicted" (facts conflict with it).
- evidence_ids: aliases of the facts that support it (required for supported/partial; empty otherwise).
- rationale: one or two sentences explaining the connection or the gap.
- gap_type (for none/partial): "missing_skill" if the facts suggest the capability is absent; "missing_documentation" if related experience exists but no approved claim documents it; otherwise null.
Eligibility: evaluate ONLY explicit hard conditions stated in the job description (minimum experience, location/on-site presence, work authorisation, required language, required licence). States: meets / does_not_meet / unknown / not_applicable, using the facts and the self-reported work authorisation. If sponsorship or authorisation is not stated, or the user's status is not recorded, the state is "unknown" — never a rejection or a confirmation. non_negotiable is true only when the job description states the condition as required.
Red flags: concerning signals in the job description (e.g. unpaid work, unrealistic scope for the level, very long hours, vague or missing compensation, pressure tactics). For a flag based on explicit text, set kind "explicit" and copy the exact words into quote. For an inference, set kind "interpretation" and quote null.
strengths / gaps: short phrases grounded in the facts and requirements. unknowns: anything you could not assess.
Never compute scores or percentages. Use only the aliases provided.`;

type MatchRow = { requirementId: string; state: MatchState; evidenceIds: string[]; rationale: string | null; gapType: string | null; userOverride: boolean };
export type EligibilityRow = EligibilityItem & { originalState?: EligibilityItem["state"]; overrideNote?: string | null };

function typeForCategory(category: string): EligibilityItem["type"] {
  return (ELIG_TYPES as readonly string[]).includes(category) ? category : category === "qualification" ? "licence" : "other";
}

export function latestAnalysis(userId: string, jobId: string): AnalysisVersion | null {
  return (
    getDb()
      .select()
      .from(schema.analysisVersions)
      .where(and(eq(schema.analysisVersions.userId, userId), eq(schema.analysisVersions.jobId, jobId)))
      .orderBy(desc(schema.analysisVersions.version))
      .get() ?? null
  );
}

/** Apply stored manual match overrides (keyed by requirement dedupKey). */
function applyMatchOverrides(rows: MatchRow[], reqs: Requirement[], meta: JobMetaExt): MatchRow[] {
  const byId = new Map(reqs.map((r) => [r.id, r]));
  const ovs = meta.matchOverrides ?? {};
  return rows.map((m) => {
    const req = byId.get(m.requirementId);
    const o = req ? ovs[req.dedupKey] : undefined;
    if (!o) return { ...m, userOverride: false };
    return { ...m, state: o.state, evidenceIds: o.evidenceIds, rationale: o.rationale ? `User override: ${o.rationale}` : "User override", gapType: o.state === "supported" ? null : m.gapType, userOverride: true };
  });
}

/**
 * Deterministic eligibility guards: every hard-condition requirement is listed; preferred conditions are never
 * non-negotiable; work authorisation without a self-reported status is "unknown"; user overrides are applied and logged.
 */
function finalizeEligibility(items: EligibilityRow[], reqs: Requirement[], meta: JobMetaExt, workAuthCount: number): EligibilityRow[] {
  const byId = new Map(reqs.map((r) => [r.id, r]));
  const out: EligibilityRow[] = [];
  const covered = new Set<string>();
  for (const raw of items) {
    const base: EligibilityRow = { ...raw, state: raw.originalState ?? raw.state, userOverride: false, overrideNote: null };
    delete base.originalState;
    const req = base.requirementId ? byId.get(base.requirementId) : undefined;
    if (base.requirementId && !req) base.requirementId = null;
    if (req?.excluded) continue;
    if (req && !req.isHardCondition && req.userCorrected) continue; // the user said this is not an eligibility condition
    if (req) {
      covered.add(req.id);
      if (req.mandatoryState !== "mandatory") base.nonNegotiable = false;
    }
    if (base.type === "work_authorisation" && workAuthCount === 0 && (base.state === "meets" || base.state === "does_not_meet")) {
      base.state = "unknown";
      base.evidenceIds = [];
      base.explanation = "No self-reported work authorisation is recorded in Preferences, so this cannot be assessed. Unknown is neither a rejection nor a confirmation.";
    }
    out.push(base);
  }
  for (const r of reqs) {
    if (!r.isHardCondition || r.excluded || covered.has(r.id)) continue;
    out.push({
      requirementId: r.id,
      condition: r.quote ?? r.term,
      type: typeForCategory(r.category),
      state: "unknown",
      nonNegotiable: r.mandatoryState === "mandatory",
      evidenceIds: [],
      explanation: "Not assessed against your evidence yet. Verify this condition yourself or rerun matching.",
    });
  }
  const ovs = meta.eligibilityOverrides ?? {};
  return out.map((e) => {
    const key = eligibilityKey({ requirementDedupKey: e.requirementId ? byId.get(e.requirementId)?.dedupKey : null, condition: e.condition });
    const o = ovs[key];
    if (!o) return e;
    return { ...e, originalState: e.state, state: o.state, userOverride: true, overrideNote: o.note };
  });
}

function latestResumeText(userId: string, jobId: string): { id: string; text: string } | null {
  const rv = getDb()
    .select()
    .from(schema.resumeVersions)
    .where(and(eq(schema.resumeVersions.userId, userId), eq(schema.resumeVersions.jobId, jobId)))
    .orderBy(desc(schema.resumeVersions.createdAt), desc(schema.resumeVersions.version))
    .get();
  if (!rv) return null;
  return { id: rv.id, text: resumeContentToText(rv.content) };
}

interface PersistExtra {
  eligibility: EligibilityRow[];
  redFlags: RedFlag[];
  strengths: string[];
  gaps: string[];
  unknowns: string[];
  model: string | null;
  promptVersion: string;
  evidenceIds: string[];
  evidenceRevisionIds: string[];
  kind: "ai" | "rescore" | "manual";
  basedOnAnalysisVersionId?: string | null;
  isFixture?: boolean;
}

/** Deterministic scoring + immutable persistence of an analysis version and its matches. */
function persistAnalysis(userId: string, job: Job, jdv: JdVersion, reqs: Requirement[], rows: MatchRow[], extra: PersistExtra): AnalysisVersion {
  const db = getDb();
  const cfg: ScoringConfig = getScoringConfig(userId);
  const prefs = getPreferences(userId);
  const meta = (job.metadata ?? {}) as JobMetaExt;
  const matched = applyMatchOverrides(rows, reqs, meta);
  const byReq = new Map(matched.map((m) => [m.requirementId, m]));
  const fit = computeFit(
    reqs.map((r) => ({ id: r.id, dedupKey: r.dedupKey, mandatoryState: r.mandatoryState, critical: r.critical, excluded: r.excluded, state: byReq.get(r.id)?.state ?? "unknown" })),
    cfg,
  );
  const eligibility = finalizeEligibility(extra.eligibility, reqs, meta, prefs.workAuthorisation.length);
  const rec = recommend(fit, eligibility, cfg);
  const resume = latestResumeText(userId, job.id);
  const keywordCoverage = resume ? computeKeywordCoverage(reqs.map((r) => ({ term: r.term, normalizedTerm: r.normalizedTerm, mandatoryState: r.mandatoryState, category: r.category, excluded: r.excluded })), resume.text, resume.id) : null;
  const preferenceFit = computePreferenceFit(job, prefs);
  const unknowns = [...extra.unknowns];
  if (fit.unknown.length) unknowns.push(`${fit.unknown.length} requirement(s) could not be assessed and are excluded from job fit.`);
  const prev = latestAnalysis(userId, job.id);
  const id = newId();
  const now = nowIso();
  db.transaction((tx) => {
    tx.insert(schema.analysisVersions)
      .values({
        id,
        userId,
        jobId: job.id,
        jdVersionId: jdv.id,
        version: (prev?.version ?? 0) + 1,
        evidenceRevisionIds: extra.evidenceRevisionIds,
        evidenceIds: extra.evidenceIds,
        config: {
          scoring: cfg,
          kind: extra.kind,
          basedOnAnalysisVersionId: extra.basedOnAnalysisVersionId ?? null,
          isFixture: !!extra.isFixture,
          fit: { assessedWeight: fit.assessedWeight, totalWeight: fit.totalWeight, earned: fit.earned, lowConfidence: fit.lowConfidence, counts: fit.counts, contradicted: fit.contradicted, unknown: fit.unknown },
        },
        fitScore: fit.fit,
        assessmentCoverage: fit.assessmentCoverage,
        keywordCoverage,
        eligibility,
        recommendation: rec.recommendation,
        recommendationReason: rec.reason,
        strengths: extra.strengths,
        gaps: extra.gaps,
        unknowns: [...new Set(unknowns)],
        preferenceFit,
        redFlags: extra.redFlags,
        model: extra.model,
        promptVersion: extra.promptVersion,
        stale: false,
        createdAt: now,
      })
      .run();
    for (const r of reqs) {
      const m = byReq.get(r.id) ?? { state: "unknown" as MatchState, evidenceIds: [], rationale: "Not assessed.", gapType: null, userOverride: false };
      tx.insert(schema.matches).values({ id: newId(), userId, analysisVersionId: id, requirementId: r.id, state: m.state, evidenceIds: m.evidenceIds, rationale: m.rationale, gapType: m.gapType, userOverride: m.userOverride }).run();
    }
  });
  if (reqs.length) autoAdvanceJobStatus(userId, job.id, "analysed");
  setJobTaskStatus(userId, job.id, "analysisStatus", "succeeded");
  return getOwned(schema.analysisVersions, id, userId, "Analysis");
}

/**
 * Step B (FR-07/FR-08): AI matching of requirements against approved evidence (aliases validated), then
 * deterministic job fit, coverage, eligibility recommendation, keyword coverage and preference fit.
 */
export async function analyseJob(userId: string, jobId: string, opts: { runId?: string } = {}): Promise<AnalysisVersion> {
  let job = getOwned(schema.jobs, jobId, userId, "Job");
  const jdv = currentJdVersion(userId, job);
  let reqs = listRequirementsForVersion(userId, jdv.id);
  if (!reqs.length) {
    await extractJob(userId, jobId, opts);
    job = getOwned(schema.jobs, jobId, userId, "Job");
    reqs = listRequirementsForVersion(userId, jdv.id);
  }
  const prevStatus = job.analysisStatus;
  setJobTaskStatus(userId, jobId, "analysisStatus", "running");
  const ids = new IdMap();
  const ctx = loadApprovedContext(userId);
  const facts = formatContextForPrompt(ctx, ids);
  const prefs = getPreferences(userId);
  const active = reqs.filter((r) => !r.excluded);
  const reqLines = active.map((r) => `${ids.alias(r.id, "R")} | ${r.mandatoryState} | ${r.category} | priority ${r.priority}${r.isHardCondition ? " | HARD CONDITION" : ""}${r.critical ? " | critical" : ""} | term: ${r.term} | quote: "${r.quote ?? ""}"`);
  const factList = [
    ...ctx.evidence.map((e) => ({ alias: ids.aliasOf(e.id), text: [e.claim, ...(e.skillNames ?? [])].join(" · ") })),
    ...ctx.skills.map((s) => ({ alias: ids.aliasOf(s.id), text: s.name })),
    ...ctx.experiences.map((e) => ({ alias: ids.aliasOf(e.id), text: `${e.title} at ${e.employer}${e.description ? ` — ${e.description}` : ""}` })),
    ...ctx.education.map((e) => ({ alias: ids.aliasOf(e.id), text: [e.degree, e.field, e.institution].filter(Boolean).join(", ") })),
    ...ctx.certifications.map((c) => ({ alias: ids.aliasOf(c.id), text: c.name })),
  ].filter((f): f is { alias: string; text: string } => !!f.alias);
  const workAuth = prefs.workAuthorisation.length ? prefs.workAuthorisation.map((w) => `${w.country}: ${w.status}`).join("; ") : "(not recorded)";
  const factUnknown = (aliases: string[]) => aliases.filter((a) => !FACT_PREFIXES.some((p) => ids.has(a, p))).map((a) => `unknown fact id ${a}`);
  let result: Awaited<ReturnType<typeof runStructured<MatchOutput>>>;
  try {
    result = await runStructured<MatchOutput>(
      userId,
      {
        workflow: "jd_match",
        schemaName: "jd_match",
        system: system(MATCH_TASK),
        prompt: [
          facts,
          `\nSELF-REPORTED WORK AUTHORISATION (user-stated, unverified): ${workAuth}`,
          `LANGUAGES (user-stated): ${prefs.languages.join(", ") || "(not recorded)"}`,
          `JOB LOCATIONS: ${job.locations.join("; ") || "(not stated)"}${job.locationConfirmed ? ` (confirmed target: ${job.locationText ?? ""}${job.countryCode ? `, ${job.countryCode}` : ""})` : ""}`,
          `\nREQUIREMENTS:\n${untrusted("job_requirements", reqLines.join("\n"))}`,
          `\nJOB DESCRIPTION:\n${untrusted("job_description", jdv.rawText)}`,
        ].join("\n"),
        schema: MatchSchema,
        fixtureInput: {
          rawText: jdv.rawText,
          requirements: active.map((r) => ({ alias: ids.aliasOf(r.id), term: r.term, quote: r.quote, category: r.category, mandatoryState: r.mandatoryState, isHardCondition: r.isHardCondition })),
          facts: factList,
          workAuthorisation: prefs.workAuthorisation,
          languages: prefs.languages,
        },
      },
      {
        promptVersion: MATCH_PROMPT_VERSION,
        jobId,
        runId: opts.runId ?? null,
        inputRefs: { jdVersionId: jdv.id, requirements: active.length, facts: factList.length },
        validate: (d: MatchOutput) => [
          ...d.matches.flatMap((m) => [...(ids.has(m.requirement_id, "R") ? [] : [`unknown requirement id ${m.requirement_id}`]), ...factUnknown(m.evidence_ids)]),
          ...d.eligibility.flatMap((e) => [...(e.requirement_id && !ids.has(e.requirement_id, "R") ? [`unknown requirement id ${e.requirement_id}`] : []), ...factUnknown(e.evidence_ids)]),
        ],
      },
    );
  } catch (e) {
    const restore = e instanceof AppError && (e.code === "provider_not_configured" || e.code === "cost_limit_reached");
    setJobTaskStatus(userId, jobId, "analysisStatus", restore ? prevStatus : "failed");
    throw e;
  }
  const d = result.data;
  const aiByReq = new Map<string, MatchOutput["matches"][number]>();
  for (const m of d.matches) {
    const rid = ids.resolve(m.requirement_id);
    if (rid && !aiByReq.has(rid)) aiByReq.set(rid, m);
  }
  const rows: MatchRow[] = reqs.map((r) => {
    const m = aiByReq.get(r.id);
    if (!m) return { requirementId: r.id, state: "unknown", evidenceIds: [], rationale: r.excluded ? "Excluded from scoring by you." : "Not assessed by the model.", gapType: null, userOverride: false };
    const evidenceIds = ids.resolveAll(m.evidence_ids);
    // A positive match must cite evidence; otherwise it cannot be trusted.
    if ((m.state === "supported" || m.state === "partial") && !evidenceIds.length) {
      return { requirementId: r.id, state: "unknown", evidenceIds: [], rationale: `The model marked this ${m.state} without citing approved evidence, so it is treated as not assessable. ${m.rationale}`, gapType: "missing_documentation", userOverride: false };
    }
    return { requirementId: r.id, state: m.state, evidenceIds, rationale: m.rationale, gapType: m.state === "supported" ? null : m.gap_type, userOverride: false };
  });
  const eligibility: EligibilityRow[] = d.eligibility.map((e) => ({
    requirementId: e.requirement_id ? ids.resolve(e.requirement_id) : null,
    condition: e.condition,
    type: e.type,
    state: e.state,
    nonNegotiable: e.non_negotiable,
    evidenceIds: ids.resolveAll(e.evidence_ids),
    explanation: e.explanation,
  }));
  const evidenceIds = ctx.evidence.map((e) => e.id);
  const analysis = persistAnalysis(userId, job, jdv, reqs, rows, {
    eligibility,
    redFlags: verifyRedFlags(jdv.rawText, d.red_flags),
    strengths: d.strengths,
    gaps: d.gaps,
    unknowns: d.unknowns,
    model: result.model,
    promptVersion: result.promptVersion,
    evidenceIds,
    evidenceRevisionIds: latestEvidenceRevisionIds(userId, evidenceIds),
    kind: "ai",
    isFixture: result.isFixture,
  });
  audit(userId, "job_analysed", "job", jobId, { analysisVersion: analysis.version, model: result.model });
  return analysis;
}

/**
 * Deterministic rescoring without AI: current requirements + stored match states (previous analysis and manual
 * overrides). Creates a new immutable analysis version. Works with no AI provider (manual path).
 */
export function rescoreJob(userId: string, jobId: string, opts: { restore?: Record<string, MatchBase> } = {}): AnalysisVersion {
  const job = getOwned(schema.jobs, jobId, userId, "Job");
  const jdv = currentJdVersion(userId, job);
  const reqs = listRequirementsForVersion(userId, jdv.id);
  if (!reqs.length) throw badRequest("Add at least one requirement (manually or by extraction) before calculating scores.");
  const latest = latestAnalysis(userId, jobId);
  const meta = (job.metadata ?? {}) as JobMetaExt;
  const db = getDb();
  const prevMatches = latest ? db.select().from(schema.matches).where(and(eq(schema.matches.userId, userId), eq(schema.matches.analysisVersionId, latest.id))).all() : [];
  const prevById = new Map(prevMatches.map((m) => [m.requirementId, m]));
  const prevByKey = new Map<string, (typeof prevMatches)[number]>();
  const sameVersion = latest?.jdVersionId === jdv.id;
  if (latest && !sameVersion && prevMatches.length) {
    const prevReqs = db.select().from(schema.requirements).where(inArray(schema.requirements.id, prevMatches.map((m) => m.requirementId))).all();
    const keyOf = new Map(prevReqs.map((r) => [r.id, r.dedupKey]));
    for (const m of prevMatches) {
      const k = keyOf.get(m.requirementId);
      if (k && !m.userOverride && !prevByKey.has(k)) prevByKey.set(k, m);
    }
  }
  const rows: MatchRow[] = reqs.map((r) => {
    const p = prevById.get(r.id) ?? prevByKey.get(r.dedupKey);
    if (p && !p.userOverride) return { requirementId: r.id, state: p.state, evidenceIds: p.evidenceIds, rationale: p.rationale, gapType: p.gapType, userOverride: false };
    if (p && p.userOverride) {
      // Overrides are re-applied from job metadata; underneath, keep the assessed (pre-override) match.
      const base = meta.matchOverrides?.[r.dedupKey]?.base ?? opts.restore?.[r.id];
      if (base) return { requirementId: r.id, state: base.state, evidenceIds: base.evidenceIds, rationale: base.rationale, gapType: base.gapType, userOverride: false };
      return { requirementId: r.id, state: "unknown", evidenceIds: [], rationale: "Not assessed yet. Set a match state manually or run AI matching.", gapType: null, userOverride: false };
    }
    return { requirementId: r.id, state: "unknown", evidenceIds: [], rationale: "Not assessed yet. Set a match state manually or run AI matching.", gapType: null, userOverride: false };
  });
  const unknowns = sameVersion ? [...(latest?.unknowns ?? []).filter((u) => !/could not be assessed and are excluded/.test(u))] : [];
  if (latest && !sameVersion) unknowns.push("The job description changed since the last AI matching: strengths, gaps and red flags need “Rerun matching”.");
  if (latest?.stale) unknowns.push(`Match states were carried over from analysis v${latest.version}, which was stale. Rerun matching to reassess against current evidence.`);
  const analysis = persistAnalysis(userId, job, jdv, reqs, rows, {
    eligibility: sameVersion ? ((latest?.eligibility ?? []) as EligibilityRow[]) : [],
    redFlags: sameVersion ? (latest?.redFlags ?? []) : [],
    strengths: sameVersion ? (latest?.strengths ?? []) : [],
    gaps: sameVersion ? (latest?.gaps ?? []) : [],
    unknowns,
    model: latest?.model ?? null,
    promptVersion: RESCORE_PROMPT_VERSION,
    evidenceIds: latest?.evidenceIds ?? [],
    evidenceRevisionIds: latest?.evidenceRevisionIds ?? [],
    kind: latest ? "rescore" : "manual",
    basedOnAnalysisVersionId: latest?.id ?? null,
    isFixture: !!(latest?.config as Record<string, unknown> | undefined)?.isFixture,
  });
  audit(userId, "job_rescored", "job", jobId, { analysisVersion: analysis.version });
  return analysis;
}
