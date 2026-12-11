import "server-only";
import { z } from "zod";
import { schema } from "../../db";
import type { ResumeContent, ResumeEntry, ResumeSection } from "../../db/schema";
import { runStructured } from "../../ai/run";
import { system, untrusted } from "../../ai/prompts";
import { getAIProvider } from "../../ai/provider";
import { IdMap, formatContextForPrompt, type ApprovedContext } from "../context";
import { getOwned } from "../ownership";
import { autoAdvanceJobStatus, setJobTaskStatus } from "../jobStatus";
import { AppError, badRequest } from "../../errors";
import { jaccard } from "../../resume/diff";
import type { ResumeWarning } from "../../resume/types";
import {
  assembleContact,
  buildPlan,
  certificationsSection,
  educationSection,
  loadFacts,
  loadJobContext,
  newEntryId,
  newKey,
  profileSummary,
  sectionLabel,
  skillsSection,
  type JobContext,
  type PlanItem,
  type ResumePlan,
} from "./facts";
import { getLocaleRule, type LocaleRule } from "./locale";
import { computeWarnings, insertVersion, localeWarnings, ruleForVersion, type ResumeVersion } from "./versions";

export const RESUME_PROMPT_VERSION = "resume_generate@1";

export interface GenerateOpts {
  localeCode?: string;
  runId?: string;
  name?: string;
}

function resolveLocale(userId: string, job: typeof schema.jobs.$inferSelect | null, localeCode?: string): LocaleRule {
  if (localeCode) return getLocaleRule(userId, localeCode);
  if (job?.locationConfirmed && job.countryCode) return getLocaleRule(userId, job.countryCode);
  return getLocaleRule(userId, "GENERIC");
}

function defaultName(job: typeof schema.jobs.$inferSelect | null) {
  if (!job) return "Base resume";
  return `${job.title}${job.companyName ? ` — ${job.companyName}` : ""}`;
}

// ───────────────────────── Content assembly ─────────────────────────

interface Drafted {
  summary: ResumeEntry | null;
  skills: { id: string; name: string; category: string }[];
  bullets: Map<string, ResumeEntry[]>; // plan item key -> entries
  notes: ResumeWarning[];
}

function itemFromPlan(p: PlanItem, entries: ResumeEntry[]): ResumeSection["items"][number] {
  return { id: newKey("item"), heading: p.heading, subheading: p.subheading, dates: p.dates, sourceId: p.sourceId, entries };
}

/** Deterministic structure: headings, employers, locations and dates come from records, never the AI. */
function buildContent(userId: string, ctx: ApprovedContext, plan: ResumePlan, rule: LocaleRule, d: Drafted): { content: ResumeContent; warnings: ResumeWarning[] } {
  const { contact, warnings } = assembleContact(userId, rule.rules);
  const sections: ResumeSection[] = [];
  if (d.summary) sections.push({ id: newKey("sec"), type: "summary", title: sectionLabel(rule.rules, "summary"), items: [{ id: newKey("item"), heading: "", subheading: null, dates: null, sourceId: null, entries: [d.summary] }] });
  const sk = skillsSection(rule.rules, d.skills);
  if (sk) sections.push(sk);
  if (plan.experience.length) sections.push({ id: newKey("sec"), type: "experience", title: sectionLabel(rule.rules, "experience"), items: plan.experience.map((p) => itemFromPlan(p, d.bullets.get(p.key) ?? [])) });
  const projItems = plan.projects.filter((p) => (d.bullets.get(p.key) ?? []).length);
  if (projItems.length) sections.push({ id: newKey("sec"), type: "projects", title: sectionLabel(rule.rules, "projects"), items: projItems.map((p) => itemFromPlan(p, d.bullets.get(p.key)!)) });
  const ed = educationSection(ctx, rule.rules);
  if (ed) sections.push(ed);
  const ce = certificationsSection(ctx, rule.rules);
  if (ce) sections.push(ce);
  return { content: { contact, sections }, warnings: [...warnings, ...d.notes] };
}

/** Deterministic draft: bullets are approved evidence claims verbatim, ranked by the selection plan. */
function assembleDraft(userId: string, plan: ResumePlan): Drafted {
  const bullets = new Map<string, ResumeEntry[]>();
  for (const p of [...plan.experience, ...plan.projects]) {
    bullets.set(
      p.key,
      p.candidates.slice(0, p.maxBullets).map((c) => ({ id: newEntryId(), text: c.text, evidenceIds: [c.id], requirementIds: c.requirementIds })),
    );
  }
  const summaryText = profileSummary(userId);
  const summary = summaryText ? { id: newEntryId(), text: summaryText, evidenceIds: [], requirementIds: [], manual: true } : null;
  return { summary, skills: plan.skills.slice(0, 20), bullets, notes: [] };
}

// ───────────────────────── AI drafting ─────────────────────────

const GenOut = z.object({
  summary: z.object({ text: z.string(), evidence: z.array(z.string()), requirements: z.array(z.string()) }).nullable(),
  skills: z.array(z.string()),
  items: z.array(z.object({ source: z.string(), bullets: z.array(z.object({ text: z.string(), evidence: z.array(z.string()), requirements: z.array(z.string()) })) })),
  warnings: z.array(z.string()),
});
type GenOutT = z.infer<typeof GenOut>;

const SPELLING_NAME: Record<string, string> = { "en-US": "US English", "en-GB": "British English", "en-CA": "Canadian English", "en-AU": "Australian English", "en-IN": "Indian English", other: "the same English variant as the source facts" };

async function aiDraft(
  userId: string,
  ctx: ApprovedContext,
  jc: JobContext,
  plan: ResumePlan,
  rule: LocaleRule,
  opts: { runId?: string; onlyKeys?: Set<string>; includeSummary: boolean; includeSkills: boolean },
): Promise<{ drafted: Drafted; model: string; promptVersion: string }> {
  const ids = new IdMap();
  const facts = formatContextForPrompt(ctx, ids);
  const reqLines = plan.requirements.map((r) => `${ids.alias(r.id, "R")} [${r.mandatoryState}${r.critical ? ", critical" : ""}] ${r.term}${r.quote ? ` — "${r.quote}"` : ""}`);
  const items = [...plan.experience, ...plan.projects].filter((p) => !opts.onlyKeys || opts.onlyKeys.has(p.key));
  const itemAlias = new Map<string, PlanItem>();
  const itemLines: string[] = [];
  const fixtureItems: unknown[] = [];
  for (const p of items) {
    const a = ids.aliasOf(p.sourceId) ?? ids.alias(p.sourceId, p.kind === "experience" ? "EX" : "PR");
    itemAlias.set(a, p);
    const cands = p.candidates.slice(0, p.maxBullets + 3);
    itemLines.push(`ITEM ${a} (${p.kind}: ${p.heading}${p.subheading ? `, ${p.subheading}` : ""}) — up to ${p.maxBullets} bullets; candidate evidence in priority order: ${cands.map((c) => ids.aliasOf(c.id) ?? ids.alias(c.id, "EV")).join(", ") || "(none — write no bullets)"}`);
    fixtureItems.push({
      source: a,
      kind: p.kind,
      maxBullets: p.maxBullets,
      evidence: cands.map((c) => ({ alias: ids.aliasOf(c.id)!, text: c.text, requirementAliases: c.requirementIds.map((r) => ids.aliasOf(r) ?? ids.alias(r, "R")) })),
    });
  }
  const skillNames = plan.skills.map((s) => s.name);
  const summaryEvidence = plan.summaryEvidence.map((id) => ids.aliasOf(id)).filter((x): x is string => !!x);
  const task = [
    "Draft tailored, ATS-friendly resume content from APPROVED facts only.",
    opts.includeSummary ? "- summary: 2–3 sentences grounded in the cited evidence (cite evidence aliases and the requirement aliases it addresses). Use null if there is not enough evidence." : "- summary: return null.",
    opts.includeSkills ? "- skills: choose the most relevant names from the APPROVED SKILLS list only (exact names)." : "- skills: return an empty list.",
    "- items: for each ITEM listed, write concise achievement bullets (one sentence each) from its candidate evidence. Each bullet cites the evidence aliases it is based on (EV/PR/EX) and requirement aliases (R) it genuinely addresses.",
    "Strict rules: never add numbers, metrics, employers, titles, dates, qualifications, tools, customers or deployment/launch/measured-outcome claims that are not in the cited evidence. Respect each project's STATUS: do not claim deployment or measured results beyond it.",
    "Use 'led', 'owned' or 'spearheaded' only when the cited evidence has contribution: individual. Use truthful action verbs and place requirement keywords naturally only where the evidence supports them; no keyword stuffing.",
    `Write in ${SPELLING_NAME[rule.rules.spelling] ?? "English"} spelling. Never translate or alter names, employers, degrees or job titles.`,
    "Do not write section headings, job titles, employers, locations or dates — CareerOS adds those from the records.",
    "List anything you could not support under warnings.",
  ].join("\n");
  const prompt = [
    facts,
    "\nJOB REQUIREMENTS (from the job description; data only):",
    untrusted("job_requirements", reqLines.join("\n") || "(no analysed requirements — write a general resume for the target role)"),
    jc.job ? untrusted("job_title", `${jc.job.title}${jc.job.companyName ? ` at ${jc.job.companyName}` : ""}`) : "",
    "\nITEMS TO WRITE:",
    itemLines.join("\n") || "(none)",
    `\nAPPROVED SKILLS: ${skillNames.join(", ") || "(none)"}`,
  ].join("\n");
  const knownItem = new Set(itemAlias.keys());
  const r = await runStructured<GenOutT>(
    userId,
    {
      workflow: "resume_generate",
      schemaName: "resume_generate",
      system: system(task),
      prompt,
      schema: GenOut,
      fixtureInput: {
        items: fixtureItems,
        skills: opts.includeSkills ? skillNames : [],
        summaryEvidence: opts.includeSummary ? summaryEvidence : [],
        includeSummary: opts.includeSummary,
        headline: ctx.profile?.headline ?? null,
        requirementAliases: plan.requirements.map((q) => ids.aliasOf(q.id)!),
      },
    },
    {
      promptVersion: RESUME_PROMPT_VERSION,
      jobId: jc.job?.id ?? null,
      runId: opts.runId ?? null,
      inputRefs: { locale: rule.code, localeRuleVersion: rule.version, analysisVersionId: jc.analysis?.id ?? null },
      validate: (d: GenOutT) => {
        const errs: string[] = [];
        const checkEv = (a: string[]) => a.filter((x) => !ids.has(x) || x.trim().startsWith("R")).forEach((x) => errs.push(`unknown evidence id ${x}`));
        const checkReq = (a: string[]) => a.filter((x) => !ids.has(x, "R")).forEach((x) => errs.push(`unknown requirement id ${x}`));
        if (d.summary) {
          checkEv(d.summary.evidence);
          checkReq(d.summary.requirements);
        }
        for (const it of d.items) {
          if (!knownItem.has(it.source.trim())) errs.push(`unknown item ${it.source}`);
          for (const b of it.bullets) {
            checkEv(b.evidence);
            checkReq(b.requirements);
          }
        }
        return errs;
      },
    },
  );
  const d = r.data;
  const bullets = new Map<string, ResumeEntry[]>();
  for (const it of d.items) {
    const p = itemAlias.get(it.source.trim());
    if (!p) continue;
    const list = bullets.get(p.key) ?? [];
    for (const b of it.bullets.slice(0, p.maxBullets)) {
      if (!b.text.trim()) continue;
      list.push({ id: newEntryId(), text: b.text.trim(), evidenceIds: ids.resolveAll(b.evidence), requirementIds: ids.resolveAll(b.requirements) });
    }
    bullets.set(p.key, list);
  }
  const allowed = new Map(plan.skills.map((s) => [s.name.toLowerCase(), s]));
  const chosen: { id: string; name: string; category: string }[] = [];
  const notes: ResumeWarning[] = d.warnings.filter((w) => w.trim()).map((w) => ({ code: "ai_note", message: w.trim().slice(0, 300) }));
  for (const name of d.skills) {
    const s = allowed.get(name.trim().toLowerCase());
    if (s && !chosen.some((c) => c.id === s.id)) chosen.push(s);
    else if (!s) notes.push({ code: "skill_dropped", message: `Skill "${name.slice(0, 60)}" was suggested but is not an approved skill, so it was left out.` });
  }
  const summary = d.summary && d.summary.text.trim() ? { id: newEntryId(), text: d.summary.text.trim(), evidenceIds: ids.resolveAll(d.summary.evidence), requirementIds: ids.resolveAll(d.summary.requirements) } : null;
  return { drafted: { summary, skills: chosen, bullets, notes }, model: r.model, promptVersion: r.promptVersion };
}

// ───────────────────────── Public API ─────────────────────────

async function produce(userId: string, jobId: string | null, opts: GenerateOpts, mode: "ai" | "assemble"): Promise<ResumeVersion> {
  const job = jobId ? getOwned(schema.jobs, jobId, userId, "Job") : null;
  const rule = resolveLocale(userId, job, opts.localeCode);
  const { ctx } = loadFacts(userId);
  if (!ctx.experiences.length && !ctx.evidence.length && !ctx.education.length) {
    throw badRequest("No approved career facts yet. Approve experience and evidence in Career Profile before building a resume.");
  }
  const jc = loadJobContext(userId, job);
  const plan = buildPlan(ctx, jc, rule.rules);
  const prevStatus = job?.resumeStatus;
  if (job) setJobTaskStatus(userId, job.id, "resumeStatus", "running");
  try {
    let drafted: Drafted;
    let model: string | null = null;
    let promptVersion: string | null = null;
    if (mode === "ai") {
      const r = await aiDraft(userId, ctx, jc, plan, rule, { runId: opts.runId, includeSummary: true, includeSkills: true });
      drafted = r.drafted;
      if (!drafted.skills.length) drafted.skills = plan.skills.slice(0, 20);
      model = r.model;
      promptVersion = r.promptVersion;
    } else {
      drafted = assembleDraft(userId, plan);
      promptVersion = "assemble@1";
    }
    const { content, warnings } = buildContent(userId, ctx, plan, rule, drafted);
    const extra = [...localeWarnings(job), ...warnings];
    const wanted = (opts.localeCode ?? (job?.locationConfirmed ? job.countryCode : null))?.toUpperCase();
    if (wanted && wanted !== rule.code) extra.push({ code: "locale_fallback", message: `No country profile exists for ${wanted}; the generic safe profile was used. Add one under Studio → Templates.` });
    const allWarnings = computeWarnings(userId, content, extra);
    const v = insertVersion(userId, {
      jobId: job?.id ?? null,
      parentVersionId: null,
      name: opts.name?.trim() || defaultName(job),
      rule,
      content,
      source: "generated",
      analysisVersionId: jc.analysis?.id ?? null,
      model,
      promptVersion,
      warnings: allWarnings,
    });
    if (job) {
      setJobTaskStatus(userId, job.id, "resumeStatus", "succeeded");
      autoAdvanceJobStatus(userId, job.id, "preparing");
    }
    return v;
  } catch (err) {
    if (job) setJobTaskStatus(userId, job.id, "resumeStatus", err instanceof AppError && err.code === "provider_not_configured" ? (prevStatus ?? "not_started") : "failed");
    throw err;
  }
}

/** FR-09: evidence-grounded AI generation. Throws provider_not_configured (424) when no AI provider — use assembleResume. */
export async function generateResume(userId: string, jobId: string | null, opts: GenerateOpts = {}): Promise<ResumeVersion> {
  return produce(userId, jobId, opts, "ai");
}

/** Manual path without AI: deterministic draft from approved facts (bullets = approved evidence claims). */
export async function assembleResume(userId: string, jobId: string | null, opts: GenerateOpts = {}): Promise<ResumeVersion> {
  return produce(userId, jobId, opts, "assemble");
}

/**
 * Regenerate one section → new draft version. Entries marked `manual` are preserved unless the user accepts
 * replacements (`replaceManual`). Uses AI when configured, otherwise the deterministic assembler.
 */
export async function regenerateSection(
  userId: string,
  resumeVersionId: string,
  sectionId: string,
  opts: { replaceManual?: boolean; runId?: string; mode?: "ai" | "assemble" } = {},
): Promise<ResumeVersion> {
  const base = getOwned(schema.resumeVersions, resumeVersionId, userId, "Resume version");
  const section = base.content.sections.find((s) => s.id === sectionId);
  if (!section) throw badRequest("Section not found in this resume version");
  const job = base.jobId ? getOwned(schema.jobs, base.jobId, userId, "Job") : null;
  const rule = ruleForVersion(userId, base);
  const { ctx } = loadFacts(userId);
  const jc = loadJobContext(userId, job);
  const plan = buildPlan(ctx, jc, rule.rules);
  const useAi = opts.mode !== "assemble" && !!getAIProvider(userId) && ["summary", "skills", "experience", "projects"].includes(section.type);

  let fresh: ResumeSection | null = null;
  let model = base.model;
  let promptVersion = base.promptVersion;
  const planItems = section.type === "experience" ? plan.experience : section.type === "projects" ? plan.projects : [];
  let drafted: Drafted;
  if (useAi) {
    const r = await aiDraft(userId, ctx, jc, plan, rule, {
      runId: opts.runId,
      onlyKeys: new Set(planItems.map((p) => p.key)),
      includeSummary: section.type === "summary",
      includeSkills: section.type === "skills",
    });
    drafted = r.drafted;
    model = r.model;
    promptVersion = r.promptVersion;
    if (section.type === "skills" && !drafted.skills.length) drafted.skills = plan.skills.slice(0, 20);
  } else drafted = assembleDraft(userId, plan);

  if (section.type === "summary") fresh = drafted.summary ? { ...section, items: [{ id: newKey("item"), heading: "", subheading: null, dates: null, sourceId: null, entries: [drafted.summary] }] } : null;
  else if (section.type === "skills") fresh = skillsSection(rule.rules, drafted.skills);
  else if (section.type === "experience" || section.type === "projects") fresh = { ...section, items: planItems.filter((p) => section.type === "experience" || (drafted.bullets.get(p.key) ?? []).length).map((p) => itemFromPlan(p, drafted.bullets.get(p.key) ?? [])) };
  else if (section.type === "education") fresh = educationSection(ctx, rule.rules);
  else if (section.type === "certifications") fresh = certificationsSection(ctx, rule.rules);
  else throw badRequest("Custom sections are edited manually");

  const merged = mergeSection(section, fresh, !!opts.replaceManual);
  const content: ResumeContent = { ...base.content, sections: base.content.sections.map((s) => (s.id === section.id ? merged : s)) };
  const warnings = computeWarnings(userId, content, [...localeWarnings(job), ...base.warnings.filter((w) => w.code.startsWith("contact_"))]);
  const preserved = section.items.flatMap((i) => i.entries).filter((e) => e.manual).length;
  if (preserved && !opts.replaceManual) warnings.push({ code: "manual_preserved", message: `${preserved} manually edited entr${preserved === 1 ? "y was" : "ies were"} kept in "${section.title}". Regenerate with "replace my edits" to accept new text instead.` });
  return insertVersion(userId, { jobId: base.jobId, parentVersionId: base.id, name: base.name, rule, content, source: "regenerated", analysisVersionId: jc.analysis?.id ?? base.analysisVersionId, model, promptVersion, warnings, diffBase: base });
}

function sameEvidence(a: string[], b: string[]) {
  return a.length > 0 && a.length === b.length && a.every((x) => b.includes(x));
}

/** Merge a freshly generated section into the old one, keeping manual entries (unless replaceManual). */
export function mergeSection(old: ResumeSection, fresh: ResumeSection | null, replaceManual: boolean): ResumeSection {
  const base: ResumeSection = fresh ? { ...fresh, id: old.id, title: old.title, type: old.type } : { ...old, items: [] };
  if (replaceManual) return base;
  const oldManual = old.items.flatMap((i) => i.entries).filter((e) => e.manual);
  if (old.type === "summary" && oldManual.length) return old; // a hand-written summary wins over a regenerated one
  if (old.type === "skills" && oldManual.length && base.items[0]) {
    const prefix = (t: string) => t.split(":")[0].trim().toLowerCase();
    const manualPrefixes = new Set(oldManual.map((e) => prefix(e.text)));
    const fresh0 = base.items[0].entries.filter((e) => !manualPrefixes.has(prefix(e.text)));
    return { ...base, items: [{ ...base.items[0], entries: [...oldManual, ...fresh0] }] };
  }
  const items = base.items.map((it) => ({ ...it, entries: [...it.entries] }));
  for (const oldItem of old.items) {
    const manual = oldItem.entries.filter((e) => e.manual);
    if (!manual.length) continue;
    let target = items.find((i) => (oldItem.sourceId ? i.sourceId === oldItem.sourceId : !i.sourceId && i.heading === oldItem.heading));
    if (!target) {
      target = { ...oldItem, entries: [] };
      items.push(target);
    }
    // Drop fresh entries that restate a manual entry; keep manual entries in their original order at the top.
    target.entries = [...manual, ...target.entries.filter((e) => !manual.some((m) => m.id === e.id || jaccard(m.text, e.text) >= 0.6 || sameEvidence(m.evidenceIds, e.evidenceIds)))];
  }
  return { ...base, items };
}
