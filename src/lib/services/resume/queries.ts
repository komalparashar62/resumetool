import "server-only";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "../../db";
import { getAIStatus } from "../../ai/provider";
import { getOwned } from "../ownership";
import { computeKeywordCoverage } from "../../scoring/keywords";
import { isBlockingWarning } from "../../resume/claims";
import { resumeToPlainText } from "../../resume/text";
import type { ResumeValidation } from "../../resume/types";
import { loadFacts, loadJobContext } from "./facts";
import { getLocaleRule, listLocaleRules, verificationLabel } from "./locale";
import { listExports } from "./export";
import { listReviews } from "./review";
import { listJobResumes, ruleForVersion, type ResumeVersion } from "./versions";

export function summarize(v: ResumeVersion) {
  const validation = v.validation as ResumeValidation | null;
  return {
    id: v.id,
    jobId: v.jobId,
    version: v.version,
    name: v.name,
    status: v.status,
    localeCode: v.localeCode,
    localeRuleVersion: v.localeRuleVersion,
    source: v.source,
    stale: v.stale,
    parentVersionId: v.parentVersionId,
    model: v.model,
    isFixture: v.model === "test-fixture",
    warningsCount: v.warnings.length,
    blockingCount: v.warnings.filter(isBlockingWarning).length,
    validationPassed: validation?.passed ?? null,
    manualException: v.manualException,
    createdAt: v.createdAt,
  };
}

function localeOptions(userId: string) {
  return listLocaleRules(userId).map((l) => ({ code: l.code, name: l.effective.name, version: l.effective.version, verification: verificationLabel(l.effective.verificationStatus) }));
}

export function jobResumeOverview(userId: string, jobId: string) {
  const job = getOwned(schema.jobs, jobId, userId, "Job");
  const versions = listJobResumes(userId, jobId).map(summarize);
  const jc = loadJobContext(userId, job);
  const suggested = job.locationConfirmed && job.countryCode ? job.countryCode : "GENERIC";
  return {
    job: { id: job.id, title: job.title, companyName: job.companyName, locationText: job.locationText, locationConfirmed: job.locationConfirmed, countryCode: job.countryCode, resumeStatus: job.resumeStatus },
    versions,
    ai: getAIStatus(userId),
    locales: localeOptions(userId),
    suggestedLocale: suggested,
    analysis: jc.analysis ? { id: jc.analysis.id, version: jc.analysis.version, stale: jc.analysis.stale, requirements: jc.requirements.length } : null,
  };
}

export function getResumeDetail(userId: string, resumeVersionId: string) {
  const v = getOwned(schema.resumeVersions, resumeVersionId, userId, "Resume version");
  const job = v.jobId ? getOwned(schema.jobs, v.jobId, userId, "Job") : null;
  const jc = loadJobContext(userId, job);
  const { ctx, index } = loadFacts(userId);
  const cited = new Set(v.content.sections.flatMap((s) => s.items.flatMap((i) => i.entries.flatMap((e) => e.evidenceIds))));
  const evById = new Map(ctx.evidence.map((e) => [e.id, e]));
  const label = (id: string): { kind: string; label: string; text: string; metric: string | null; contribution: string | null } | null => {
    const r = index.records[id];
    if (!r) return null;
    if (r.kind === "evidence") {
      const e = evById.get(id)!;
      return { kind: "evidence", label: e.kind, text: e.claim, metric: e.metricValue ? `${e.metricName ?? "metric"}: ${e.metricValue}${e.metricUnit ? " " + e.metricUnit : ""}${e.timeframe ? ` (${e.timeframe})` : ""}` : null, contribution: e.contribution };
    }
    return { kind: r.kind, label: r.kind, text: r.text, metric: null, contribution: null };
  };
  const facts: Record<string, ReturnType<typeof label> & { approved: boolean }> = {};
  for (const id of cited) {
    const l = label(id);
    facts[id] = l ? { ...l, approved: true } : { kind: "unknown", label: "Not approved or deleted", text: "This record is no longer an approved fact.", metric: null, contribution: null, approved: false };
  }
  const requirements = Object.fromEntries(jc.requirements.map((r) => [r.id, { id: r.id, term: r.term, mandatoryState: r.mandatoryState, category: r.category, quote: r.quote, critical: r.critical }]));
  const keywordCoverage = job ? computeKeywordCoverage(jc.requirements.map((r) => ({ term: r.term, normalizedTerm: r.normalizedTerm, mandatoryState: r.mandatoryState, category: r.category, excluded: r.excluded })), resumeToPlainText(v.content), v.id) : null;
  const rule = ruleForVersion(userId, v);
  const current = getLocaleRule(userId, v.localeCode);
  const siblings = (v.jobId ? listJobResumes(userId, v.jobId) : getDb().select().from(schema.resumeVersions).where(eq(schema.resumeVersions.userId, userId)).orderBy(desc(schema.resumeVersions.createdAt)).all().filter((x) => !x.jobId)).map(summarize);
  return {
    version: v,
    summary: summarize(v),
    job: job ? { id: job.id, title: job.title, companyName: job.companyName, locationConfirmed: job.locationConfirmed, countryCode: job.countryCode } : null,
    exports: listExports(userId, v.id),
    reviews: listReviews(userId, v.id),
    facts,
    requirements,
    keywordCoverage,
    rule: { id: rule.id, code: rule.code, name: rule.name, version: rule.version, verificationStatus: rule.verificationStatus, verification: verificationLabel(rule.verificationStatus), reviewedAt: rule.reviewedAt, rules: rule.rules, sources: rule.sources },
    newerRuleVersion: current.id !== rule.id ? current.version : null,
    plainText: resumeToPlainText(v.content),
    siblings,
    ai: getAIStatus(userId),
    locales: localeOptions(userId),
  };
}

export function listResumeLibrary(userId: string) {
  const db = getDb();
  const versions = db.select().from(schema.resumeVersions).where(eq(schema.resumeVersions.userId, userId)).orderBy(desc(schema.resumeVersions.createdAt)).all();
  const jobs = new Map(db.select({ id: schema.jobs.id, title: schema.jobs.title, companyName: schema.jobs.companyName }).from(schema.jobs).where(eq(schema.jobs.userId, userId)).all().map((j) => [j.id, j]));
  const exports = listExports(userId);
  return {
    versions: versions.map((v) => ({ ...summarize(v), job: v.jobId ? (jobs.get(v.jobId) ?? null) : null })),
    exports: exports.map((e) => ({ id: e.id, resumeVersionId: e.resumeVersionId, format: e.format, filename: e.filename, size: e.size, validated: e.validated, localeRuleVersion: e.localeRuleVersion, createdAt: e.createdAt, downloadUrl: `/api/exports/${e.id}/download` })),
    ai: getAIStatus(userId),
    locales: localeOptions(userId),
  };
}
