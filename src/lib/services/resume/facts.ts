import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "../../db";
import type { LocaleRuleSet, ProjectStatus, ResumeContent, ResumeSection } from "../../db/schema";
import { loadApprovedContext, type ApprovedContext } from "../context";
import { maxClaimableStage, parsePartialDate } from "../../profile/rules";
import { containsTerm, normalizeTerm } from "../../scoring/keywords";
import type { FactIndex, FactRecord } from "../../resume/claims";
import { formatDateRange, formatResumeDate, sortReverseChrono } from "../../resume/dates";
import type { ResumeWarning } from "../../resume/types";

export type Requirement = typeof schema.requirements.$inferSelect;
export type Job = typeof schema.jobs.$inferSelect;

const join = (...parts: (string | number | null | undefined)[]) => parts.filter((p) => p !== null && p !== undefined && String(p).trim()).join(" ");

/** Index of every APPROVED record a resume entry may cite, with the text used for number checks. */
export function buildFactIndex(ctx: ApprovedContext): FactIndex {
  const records: Record<string, FactRecord> = {};
  for (const e of ctx.experiences) records[e.id] = { id: e.id, kind: "experience", text: join(e.title, e.employer, e.location, e.startDate, e.endDate, e.description) };
  for (const p of ctx.projects)
    records[p.id] = { id: p.id, kind: "project", projectId: p.id, text: join(p.name, p.businessProblem, p.contextDomain, p.users, p.scope, p.personalRole, p.ownership, p.decisions, p.collaboration, p.technicalInvolvement, p.outcome, p.startDate, p.endDate, p.skillNames.join(" ")) };
  for (const ev of ctx.evidence)
    records[ev.id] = { id: ev.id, kind: "evidence", contribution: ev.contribution, projectId: ev.parentType === "project" ? ev.parentId : null, text: join(ev.claim, ev.metricName, ev.metricValue, ev.metricUnit, ev.timeframe, ev.baseline, ev.supportingNote) };
  for (const s of ctx.skills) records[s.id] = { id: s.id, kind: "skill", text: join(s.name, s.years) };
  for (const e of ctx.education) records[e.id] = { id: e.id, kind: "education", text: join(e.degree, e.field, e.institution, e.grade, e.startDate, e.endDate) };
  for (const c of ctx.certifications) records[c.id] = { id: c.id, kind: "certification", text: join(c.name, c.issuer, c.issuedDate, c.expiryDate) };
  const projectClaimable: Record<string, ProjectStatus | null> = {};
  for (const p of ctx.projects) {
    const evs = ctx.evidence.filter((e) => e.parentType === "project" && e.parentId === p.id);
    projectClaimable[p.id] = maxClaimableStage(p.projectStatus, evs);
  }
  const experiences = ctx.experiences.map((e) => ({ id: e.id, title: e.title, startDate: e.startDate, endDate: e.endDate, isCurrent: e.isCurrent }));
  return { records, projectClaimable, experiences };
}

export function loadFacts(userId: string) {
  const ctx = loadApprovedContext(userId);
  return { ctx, index: buildFactIndex(ctx) };
}

/** Job + latest analysis + requirements + matches. Null-safe for base resumes (no job). */
export function loadJobContext(userId: string, job: Job | null) {
  if (!job) return { job: null, analysis: null, requirements: [] as Requirement[], matches: [] as (typeof schema.matches.$inferSelect)[] };
  const db = getDb();
  const analysis =
    db
      .select()
      .from(schema.analysisVersions)
      .where(and(eq(schema.analysisVersions.userId, userId), eq(schema.analysisVersions.jobId, job.id)))
      .orderBy(desc(schema.analysisVersions.version), desc(schema.analysisVersions.createdAt))
      .get() ?? null;
  const jdVersionId = analysis?.jdVersionId ?? job.currentJdVersionId;
  const requirements = jdVersionId
    ? db
        .select()
        .from(schema.requirements)
        .where(and(eq(schema.requirements.userId, userId), eq(schema.requirements.jdVersionId, jdVersionId)))
        .all()
        .filter((r) => !r.excluded)
    : [];
  const matches = analysis ? db.select().from(schema.matches).where(and(eq(schema.matches.userId, userId), eq(schema.matches.analysisVersionId, analysis.id))).all() : [];
  return { job, analysis, requirements, matches };
}
export type JobContext = ReturnType<typeof loadJobContext>;

// ───────────────────────── Selection plan ─────────────────────────

export interface Candidate {
  id: string; // evidence id, or the project/experience id when no evidence exists
  text: string;
  requirementIds: string[];
  score: number;
}
export interface PlanItem {
  key: string; // stable id for the item within this resume
  kind: "experience" | "project";
  sourceId: string;
  heading: string;
  subheading: string | null;
  dates: string | null;
  candidates: Candidate[];
  maxBullets: number;
}
export interface ResumePlan {
  experience: PlanItem[];
  projects: PlanItem[];
  skills: { id: string; name: string; category: string; score: number }[];
  summaryEvidence: string[];
  requirements: Requirement[];
}

function yearsAgo(end: string | null | undefined, isCurrent: boolean, now = new Date()): number {
  if (isCurrent) return 0;
  const d = parsePartialDate(end);
  if (!d) return 5;
  return Math.max(0, (now.getTime() - d.getTime()) / (365.25 * 86400_000));
}

/**
 * Rank approved evidence: matched to mandatory requirements first (latest analysis via `matches`), then
 * keyword relevance to requirements, recency, and verified impact (metric, individual contribution).
 */
export function buildPlan(ctx: ApprovedContext, jc: JobContext, rules: LocaleRuleSet): ResumePlan {
  const reqById = new Map(jc.requirements.map((r) => [r.id, r]));
  const matchedReqs = new Map<string, Set<string>>(); // evidenceId -> requirementIds
  const matchBoost = new Map<string, number>();
  for (const m of jc.matches) {
    if (m.state !== "supported" && m.state !== "partial") continue;
    const r = reqById.get(m.requirementId);
    if (!r) continue;
    for (const evId of m.evidenceIds) {
      if (!matchedReqs.has(evId)) matchedReqs.set(evId, new Set());
      matchedReqs.get(evId)!.add(r.id);
      const w = (r.mandatoryState === "mandatory" ? 10 : 4) * (m.state === "supported" ? 1 : 0.6) + (r.critical ? 3 : 0);
      matchBoost.set(evId, (matchBoost.get(evId) ?? 0) + w);
    }
  }
  const expById = new Map(ctx.experiences.map((e) => [e.id, e]));
  const projById = new Map(ctx.projects.map((p) => [p.id, p]));

  const relevance = (text: string, skillNames: string[]) => {
    const norm = normalizeTerm(`${text} ${skillNames.join(" ")}`);
    const hits: string[] = [];
    let s = 0;
    for (const r of jc.requirements) {
      if (containsTerm(norm, r.normalizedTerm || r.term)) {
        hits.push(r.id);
        s += r.mandatoryState === "mandatory" ? 2 : 1;
      }
    }
    return { score: s, hits };
  };

  const scoreEvidence = (ev: ApprovedContext["evidence"][number]): Candidate => {
    let recencyEnd: { end: string | null; current: boolean } = { end: null, current: false };
    if (ev.parentType === "experience" && ev.parentId && expById.has(ev.parentId)) {
      const e = expById.get(ev.parentId)!;
      recencyEnd = { end: e.endDate, current: e.isCurrent };
    } else if (ev.parentType === "project" && ev.parentId && projById.has(ev.parentId)) {
      const p = projById.get(ev.parentId)!;
      recencyEnd = { end: p.endDate, current: !p.endDate };
    }
    const rel = relevance(ev.claim, ev.skillNames);
    const recency = Math.max(0, 3 - yearsAgo(recencyEnd.end, recencyEnd.current) * 0.4);
    const impact = (ev.metricValue ? 2 : 0) + (ev.contribution === "individual" ? 1 : 0) + (ev.kind === "achievement" ? 1 : 0);
    const reqIds = new Set([...(matchedReqs.get(ev.id) ?? []), ...rel.hits]);
    return { id: ev.id, text: ev.claim.trim(), requirementIds: [...reqIds], score: (matchBoost.get(ev.id) ?? 0) + rel.score + recency + impact };
  };

  const fmt = rules.dateFormat;
  const exps = sortReverseChrono(ctx.experiences);
  const experience: PlanItem[] = exps.map((e, idx) => {
    const projIds = new Set(ctx.projects.filter((p) => p.experienceId === e.id).map((p) => p.id));
    const evs = ctx.evidence.filter((ev) => (ev.parentType === "experience" && ev.parentId === e.id) || (ev.parentType === "project" && ev.parentId && projIds.has(ev.parentId)));
    let candidates = evs.map(scoreEvidence).sort((a, b) => b.score - a.score);
    if (!candidates.length && e.description && e.description.trim().length <= 300) candidates = [{ id: e.id, text: e.description.trim(), requirementIds: relevance(e.description, []).hits, score: 0 }];
    const age = yearsAgo(e.endDate, e.isCurrent);
    const maxBullets = idx < 2 ? 6 : age > 10 ? 3 : 4;
    return {
      key: `exp-${e.id}`,
      kind: "experience",
      sourceId: e.id,
      heading: e.title,
      subheading: [e.employer, e.location].filter(Boolean).join(" · ") || null,
      dates: formatDateRange(e.startDate, e.endDate, e.isCurrent, fmt),
      candidates,
      maxBullets,
    };
  });

  const standalone = sortReverseChrono(ctx.projects.filter((p) => !p.experienceId || !expById.has(p.experienceId)).map((p) => ({ ...p, isCurrent: false })));
  const projects: PlanItem[] = standalone
    .map((p) => {
      const evs = ctx.evidence.filter((ev) => ev.parentType === "project" && ev.parentId === p.id);
      let candidates = evs.map(scoreEvidence).sort((a, b) => b.score - a.score);
      if (!candidates.length && p.outcome?.trim()) candidates = [{ id: p.id, text: p.outcome.trim(), requirementIds: relevance(p.outcome, p.skillNames).hits, score: 0 }];
      const name = p.confidentiality === "confidential" ? "Confidential project" : p.name;
      return {
        key: `proj-${p.id}`,
        kind: "project" as const,
        sourceId: p.id,
        heading: name,
        subheading: p.contextDomain ?? null,
        dates: formatDateRange(p.startDate, p.endDate, false, fmt),
        candidates,
        maxBullets: 3,
      };
    })
    .filter((p) => p.candidates.length)
    .sort((a, b) => Math.max(0, ...b.candidates.map((c) => c.score)) - Math.max(0, ...a.candidates.map((c) => c.score)))
    .slice(0, 4);

  const skills = ctx.skills
    .map((s) => ({ id: s.id, name: s.name, category: s.category ?? "other", score: relevance(s.name, []).score }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, 30);

  const allCands = [...experience, ...projects].flatMap((i) => i.candidates.filter((c) => ctx.evidence.some((e) => e.id === c.id)));
  const summaryEvidence = [...allCands].sort((a, b) => b.score - a.score).slice(0, 3).map((c) => c.id);
  return { experience, projects, skills, summaryEvidence, requirements: jc.requirements };
}

// ───────────────────────── Deterministic content pieces ─────────────────────────

export const DEFAULT_LABELS: Record<string, string> = { summary: "Summary", skills: "Skills", experience: "Experience", projects: "Projects", education: "Education", certifications: "Certifications" };
export function sectionLabel(rules: LocaleRuleSet, type: string): string {
  return rules.sectionLabels?.[type] || DEFAULT_LABELS[type] || type;
}

const SKILL_LABELS: Record<string, string> = { technical: "Technical", tool: "Tools", product: "Product", domain: "Domain", language: "Languages", leadership: "Leadership", other: "Other" };

export function newEntryId() {
  return `e_${crypto.randomUUID().slice(0, 12)}`;
}
export function newKey(prefix: string) {
  return `${prefix}_${crypto.randomUUID().slice(0, 10)}`;
}

/** Skills grouped by category, one entry per category, citing the approved skill records. */
export function skillsSection(rules: LocaleRuleSet, chosen: { id: string; name: string; category: string }[]): ResumeSection | null {
  if (!chosen.length) return null;
  const groups = new Map<string, typeof chosen>();
  for (const s of chosen) {
    const k = SKILL_LABELS[s.category] ? s.category : "other";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(s);
  }
  const entries = [...groups.entries()].map(([cat, list]) => ({ id: newEntryId(), text: `${SKILL_LABELS[cat]}: ${list.map((s) => s.name).join(", ")}`, evidenceIds: list.map((s) => s.id), requirementIds: [] as string[] }));
  return { id: newKey("sec"), type: "skills", title: sectionLabel(rules, "skills"), items: [{ id: newKey("item"), heading: "", subheading: null, dates: null, sourceId: null, entries }] };
}

export function educationSection(ctx: ApprovedContext, rules: LocaleRuleSet): ResumeSection | null {
  if (!ctx.education.length) return null;
  const rows = sortReverseChrono(ctx.education.map((e) => ({ ...e, isCurrent: false })));
  return {
    id: newKey("sec"),
    type: "education",
    title: sectionLabel(rules, "education"),
    items: rows.map((e) => ({
      id: newKey("item"),
      heading: [e.degree, e.field].filter(Boolean).join(", ") || e.institution,
      subheading: e.degree || e.field ? e.institution : null,
      dates: formatDateRange(e.startDate, e.endDate, false, rules.dateFormat),
      sourceId: e.id,
      entries: e.grade ? [{ id: newEntryId(), text: `Grade: ${e.grade}`, evidenceIds: [e.id], requirementIds: [] }] : [],
    })),
  };
}

export function certificationsSection(ctx: ApprovedContext, rules: LocaleRuleSet): ResumeSection | null {
  if (!ctx.certifications.length) return null;
  const rows = [...ctx.certifications].sort((a, b) => (b.issuedDate ?? "").localeCompare(a.issuedDate ?? ""));
  return {
    id: newKey("sec"),
    type: "certifications",
    title: sectionLabel(rules, "certifications"),
    items: rows.map((c) => ({ id: newKey("item"), heading: c.name, subheading: c.issuer ?? null, dates: formatResumeDate(c.issuedDate, rules.dateFormat) || null, sourceId: c.id, entries: [] })),
  };
}

/**
 * Contact assembled deterministically from the profile per locale rules. Never includes photo, DOB, marital
 * status, nationality, ID numbers or a full street address (CareerOS does not store these for resumes).
 */
export function assembleContact(userId: string, rules: LocaleRuleSet): { contact: ResumeContent["contact"]; warnings: ResumeWarning[] } {
  const db = getDb();
  const p = db.select().from(schema.profiles).where(eq(schema.profiles.userId, userId)).get();
  const u = db.select({ displayName: schema.users.displayName }).from(schema.users).where(eq(schema.users.id, userId)).get();
  const warnings: ResumeWarning[] = [];
  const name = p?.fullName?.trim() || u?.displayName || "";
  const location = [p?.city, p?.country].filter((x) => x && x.trim()).join(", ") || null;
  const links = (p?.links ?? []).filter((l) => /^https?:\/\//i.test(l.url)).slice(0, 4);
  const phone = p?.phone?.trim() || null;
  const email = p?.email?.trim() || null;
  if (!name) warnings.push({ code: "contact_missing", message: "Your full name is not set in Career Profile." });
  if (!email) warnings.push({ code: "contact_missing", message: "No email address in Career Profile; recruiters and ATS expect one." });
  if (!phone) warnings.push({ code: "contact_missing", message: "No phone number in Career Profile." });
  if (phone && !phone.startsWith("+") && /country code|\+\d/i.test(rules.contactConventions)) warnings.push({ code: "contact_phone_format", message: `This locale profile suggests a phone number with country code ("${rules.contactConventions}").` });
  return { contact: { name, email, phone, location, links }, warnings };
}

export function profileSummary(userId: string): string | null {
  const p = getDb().select({ summary: schema.profiles.summary }).from(schema.profiles).where(eq(schema.profiles.userId, userId)).get();
  return p?.summary?.trim() || null;
}

/** Relabel standard section titles and reformat item dates from source records for a locale. */
export function relocalizeContent(content: ResumeContent, fromRules: LocaleRuleSet | null, toRules: LocaleRuleSet, ctx: ApprovedContext): ResumeContent {
  const exp = new Map(ctx.experiences.map((e) => [e.id, e]));
  const proj = new Map(ctx.projects.map((p) => [p.id, p]));
  const edu = new Map(ctx.education.map((e) => [e.id, e]));
  const cert = new Map(ctx.certifications.map((c) => [c.id, c]));
  return {
    ...content,
    sections: content.sections.map((s) => {
      const oldLabel = fromRules ? sectionLabel(fromRules, s.type) : null;
      const isStandard = s.type !== "custom" && (s.title === oldLabel || s.title === DEFAULT_LABELS[s.type] || !fromRules);
      return {
        ...s,
        title: isStandard ? sectionLabel(toRules, s.type) : s.title,
        items: s.items.map((i) => {
          let dates = i.dates ?? null;
          const id = i.sourceId ?? "";
          if (exp.has(id)) dates = formatDateRange(exp.get(id)!.startDate, exp.get(id)!.endDate, exp.get(id)!.isCurrent, toRules.dateFormat);
          else if (proj.has(id)) dates = formatDateRange(proj.get(id)!.startDate, proj.get(id)!.endDate, false, toRules.dateFormat);
          else if (edu.has(id)) dates = formatDateRange(edu.get(id)!.startDate, edu.get(id)!.endDate, false, toRules.dateFormat);
          else if (cert.has(id)) dates = formatResumeDate(cert.get(id)!.issuedDate, toRules.dateFormat) || null;
          return { ...i, dates };
        }),
      };
    }),
  };
}
