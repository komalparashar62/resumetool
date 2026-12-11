import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "../../db";
import { AppError, badRequest } from "../../errors";
import { newId, nowIso } from "../../util";
import { audit } from "../../audit";
import { runStructured } from "../../ai/run";
import { system, untrusted } from "../../ai/prompts";
import { webSearch, recordSource, safeFetch } from "../../search";
import { getOwned } from "../ownership";
import { getPreferences } from "../settings";
import { aggregateSkillGaps, DEFAULT_GAP_CATEGORIES, type AggJob, type AggMatch, type AggRequirement, type AggregateOptions } from "../../learning/aggregate";

export const LEARNING_DISCLAIMER = "Completing learning tasks records your progress only. It does not create professional experience or evidence — add evidence in your Career profile only for work you have actually done.";

// ── Skill gaps ───────────────────────────────────────────────────────────

/** Load inputs for aggregation: selected jobs (default: non-archived jobs with an analysis), their requirements and latest-analysis matches. */
export function loadGapInputs(userId: string, jobIds?: string[] | null) {
  const db = getDb();
  const allJobs = db
    .select({ id: schema.jobs.id, title: schema.jobs.title, companyName: schema.jobs.companyName, archivedAt: schema.jobs.archivedAt, status: schema.jobs.status })
    .from(schema.jobs)
    .where(eq(schema.jobs.userId, userId))
    .all();
  const analyses = db
    .select({ id: schema.analysisVersions.id, jobId: schema.analysisVersions.jobId, jdVersionId: schema.analysisVersions.jdVersionId, version: schema.analysisVersions.version, createdAt: schema.analysisVersions.createdAt, stale: schema.analysisVersions.stale })
    .from(schema.analysisVersions)
    .where(eq(schema.analysisVersions.userId, userId))
    .orderBy(desc(schema.analysisVersions.version), desc(schema.analysisVersions.createdAt))
    .all();
  const latest = new Map<string, (typeof analyses)[number]>();
  for (const a of analyses) if (!latest.has(a.jobId)) latest.set(a.jobId, a);

  const candidates = allJobs.filter((j) => !j.archivedAt).map((j) => ({ id: j.id, title: j.title, companyName: j.companyName, status: j.status, hasAnalysis: latest.has(j.id), analysisStale: latest.get(j.id)?.stale ?? false }));
  let selected: AggJob[];
  if (jobIds && jobIds.length) {
    const owned = new Map(allJobs.map((j) => [j.id, j]));
    selected = jobIds.filter((id, i) => owned.has(id) && jobIds.indexOf(id) === i).map((id) => ({ id, title: owned.get(id)!.title, companyName: owned.get(id)!.companyName, hasAnalysis: latest.has(id) }));
  } else {
    selected = candidates.filter((j) => j.hasAnalysis).map((j) => ({ id: j.id, title: j.title, companyName: j.companyName, hasAnalysis: true }));
  }
  const analysed = selected.filter((j) => j.hasAnalysis);
  const jdvIds = analysed.map((j) => latest.get(j.id)!.jdVersionId);
  const analysisIds = analysed.map((j) => latest.get(j.id)!.id);
  const requirements: AggRequirement[] = jdvIds.length
    ? db
        .select({ id: schema.requirements.id, jobId: schema.requirements.jobId, term: schema.requirements.term, normalizedTerm: schema.requirements.normalizedTerm, category: schema.requirements.category, mandatoryState: schema.requirements.mandatoryState, excluded: schema.requirements.excluded })
        .from(schema.requirements)
        .where(and(eq(schema.requirements.userId, userId), inArray(schema.requirements.jdVersionId, jdvIds)))
        .all()
    : [];
  const matches: AggMatch[] = analysisIds.length
    ? db
        .select({ requirementId: schema.matches.requirementId, state: schema.matches.state, gapType: schema.matches.gapType, evidenceIds: schema.matches.evidenceIds })
        .from(schema.matches)
        .where(and(eq(schema.matches.userId, userId), inArray(schema.matches.analysisVersionId, analysisIds)))
        .all()
    : [];
  return { candidates, selected, requirements, matches };
}

export function computeSkillGaps(userId: string, opts: { jobIds?: string[] | null; categories?: string[] | null; mandatory?: AggregateOptions["mandatory"] } = {}) {
  const prefs = getPreferences(userId);
  const { candidates, selected, requirements, matches } = loadGapInputs(userId, opts.jobIds);
  const categories = opts.categories === undefined ? DEFAULT_GAP_CATEGORIES : opts.categories;
  const result = aggregateSkillGaps(selected, requirements, matches, { categories, mandatory: opts.mandatory ?? "all", targetRoles: prefs.targetRoles ?? [] });
  return { ...result, candidates, selectedJobIds: selected.map((j) => j.id), targetRoles: prefs.targetRoles ?? [], categories: categories ?? [], defaultCategories: DEFAULT_GAP_CATEGORIES };
}

// ── Learning plan (AI) ───────────────────────────────────────────────────

const PlanOut = z.object({
  skills: z.array(
    z.object({
      skillAlias: z.string(),
      lessons: z.array(z.object({ title: z.string(), summary: z.string(), keyPoints: z.array(z.string()) })),
      exercises: z.array(z.object({ title: z.string(), instructions: z.string(), deliverable: z.string() })),
      quiz: z.array(z.object({ question: z.string(), options: z.array(z.string()), answerIndex: z.number(), explanation: z.string() })),
      roadmap: z.array(z.object({ title: z.string(), description: z.string(), durationWeeks: z.number() })),
    }),
  ),
  unknowns: z.array(z.string()),
});
export type LearningPlanOutput = z.infer<typeof PlanOut>;
const PROMPT_VERSION = "learning_plan@1";

export async function generateLearningPlan(userId: string, input: { skills: string[]; jobIds?: string[] | null; categories?: string[] | null }) {
  if (!input.skills.length) throw badRequest("Choose at least one skill gap.");
  if (input.skills.length > 5) throw badRequest("Generate a plan for at most 5 skills at a time.");
  const gaps = computeSkillGaps(userId, { jobIds: input.jobIds, categories: input.categories });
  const chosen = input.skills.map((k) => {
    const t = gaps.terms.find((x) => x.key === k || x.term === k);
    if (!t) throw badRequest(`"${k}" is not in the current skill-gap aggregation for the selected jobs.`);
    return t;
  });
  const aliases = chosen.map((t, i) => ({ alias: `G${i + 1}`, term: t.term, key: t.key, gapType: t.gapType, frequency: t.frequency, sampleSize: t.sampleSize, mandatory: t.mandatory, score: t.score }));
  const ctx = getDb()
    .select({ name: schema.skills.name, proficiency: schema.skills.proficiency })
    .from(schema.skills)
    .where(and(eq(schema.skills.userId, userId), eq(schema.skills.status, "approved")))
    .all();
  const skillLines = aliases.map((a) => `[${a.alias}] ${a.term} — ${a.gapType === "documentation_gap" ? "documentation gap (some related experience may exist but evidence is thin)" : a.gapType === "skill_gap" ? "skill gap (no supporting evidence)" : a.gapType}; required by ${a.frequency}/${a.sampleSize} analysed jobs (${a.mandatory} mandatory)`);
  const r = await runStructured(
    userId,
    {
      workflow: "learning_plan",
      schemaName: "learning_plan",
      system: system(
        "Create a concise, practical learning plan for each listed skill gap. For each skill alias give 1-3 short lessons (title, summary, key points), 1-2 hands-on exercises with a concrete deliverable, a 3-5 question multiple-choice quiz (answerIndex is the 0-based index of the correct option, with an explanation) and a progression roadmap of 2-4 steps with realistic durations in weeks. Do NOT invent URLs or resources; resources are retrieved separately. For documentation gaps, include an exercise about documenting real past work honestly. Never suggest claiming experience the user does not have. Reference skills only by the given aliases.",
      ),
      prompt: `SKILL GAPS (derived from saved job descriptions):\n${untrusted("skill_gaps", skillLines.join("\n"))}\n\nUSER'S APPROVED SKILLS (for calibrating level):\n${ctx.map((s) => `${s.name}${s.proficiency ? ` (${s.proficiency})` : ""}`).join("; ") || "(none recorded)"}`,
      schema: PlanOut,
      fixtureInput: { skills: aliases.map((a) => ({ alias: a.alias, term: a.term, gapType: a.gapType })) },
    },
    {
      promptVersion: PROMPT_VERSION,
      inputRefs: { skills: aliases.map((a) => a.key) },
      validate: (d: LearningPlanOutput) => {
        const errs: string[] = [];
        const known = new Set(aliases.map((a) => a.alias));
        for (const s of d.skills) {
          if (!known.has(s.skillAlias)) errs.push(`unknown skill alias ${s.skillAlias}`);
          s.quiz.forEach((q, i) => {
            if (!Number.isInteger(q.answerIndex) || q.answerIndex < 0 || q.answerIndex >= q.options.length) errs.push(`${s.skillAlias} quiz ${i + 1}: answerIndex out of range`);
          });
          s.roadmap.forEach((m, i) => {
            if (!(m.durationWeeks > 0 && m.durationWeeks <= 52)) errs.push(`${s.skillAlias} roadmap ${i + 1}: durationWeeks must be between 0 and 52`);
          });
        }
        return errs;
      },
    },
  );
  const db = getDb();
  const now = nowIso();
  const planId = newId();
  const meta = { planId, model: r.model, promptVersion: r.promptVersion, isFixture: r.isFixture, generatedAt: now };
  const created: string[] = [];
  db.transaction(() => {
    for (const s of r.data.skills) {
      const a = aliases.find((x) => x.alias === s.skillAlias)!;
      const base = { userId, skill: a.term, priorityScore: a.score, status: "todo", createdAt: now, updatedAt: now };
      const ins = (type: string, title: string, content: Record<string, unknown>) => {
        const id = newId();
        db.insert(schema.learningTasks).values({ id, ...base, type, title: title.slice(0, 300), content: { ...content, ...meta, gapType: a.gapType, skillKey: a.key } }).run();
        created.push(id);
      };
      s.lessons.forEach((l) => ins("lesson", l.title, { summary: l.summary, keyPoints: l.keyPoints }));
      s.exercises.forEach((e) => ins("exercise", e.title, { instructions: e.instructions, deliverable: e.deliverable }));
      if (s.quiz.length) ins("quiz", `${a.term} quiz`, { questions: s.quiz });
      s.roadmap.forEach((m, i) => ins("milestone", m.title, { description: m.description, durationWeeks: m.durationWeeks, step: i + 1, source: "learning_plan" }));
    }
  });
  audit(userId, "learning.plan_generated", "learning_plan", planId, { skills: aliases.map((a) => a.key), tasks: created.length });
  return { planId, taskIds: created, unknowns: r.data.unknowns, model: r.model, promptVersion: r.promptVersion, isFixture: r.isFixture };
}

// ── Tasks, goals, milestones ─────────────────────────────────────────────

export function listTasks(userId: string) {
  return getDb().select().from(schema.learningTasks).where(eq(schema.learningTasks.userId, userId)).orderBy(desc(schema.learningTasks.createdAt)).all();
}

export function createTask(userId: string, input: { type: string; title: string; skill?: string | null; goal?: string | null; targetDate?: string | null; notes?: string | null }) {
  const now = nowIso();
  const id = newId();
  getDb()
    .insert(schema.learningTasks)
    .values({ id, userId, type: input.type, title: input.title, skill: input.skill?.trim() || "general", goal: input.goal ?? null, targetDate: input.targetDate ?? null, content: { notes: input.notes ?? null, source: "user" }, status: "todo", createdAt: now, updatedAt: now })
    .run();
  return getOwned(schema.learningTasks, id, userId, "Learning task");
}

export function updateTask(userId: string, id: string, patch: { status?: "todo" | "in_progress" | "done"; title?: string; targetDate?: string | null; goal?: string | null; notes?: string | null; skill?: string }) {
  const cur = getOwned(schema.learningTasks, id, userId, "Learning task");
  const set: Partial<typeof schema.learningTasks.$inferInsert> = { updatedAt: nowIso() };
  if (patch.status !== undefined) {
    set.status = patch.status;
    set.completedAt = patch.status === "done" ? (cur.completedAt ?? nowIso()) : null;
  }
  if (patch.title !== undefined) set.title = patch.title;
  if (patch.targetDate !== undefined) set.targetDate = patch.targetDate;
  if (patch.goal !== undefined) set.goal = patch.goal;
  if (patch.skill !== undefined) set.skill = patch.skill;
  if (patch.notes !== undefined) set.content = { ...(cur.content ?? {}), notes: patch.notes };
  getDb().update(schema.learningTasks).set(set).where(eq(schema.learningTasks.id, id)).run();
  return getOwned(schema.learningTasks, id, userId, "Learning task");
}

export function deleteTask(userId: string, id: string) {
  getOwned(schema.learningTasks, id, userId, "Learning task");
  getDb().delete(schema.learningTasks).where(eq(schema.learningTasks.id, id)).run();
}

// ── Resources ────────────────────────────────────────────────────────────

export function listResources(userId: string) {
  return getDb()
    .select({ r: schema.learningResources, isFixture: schema.sources.isFixture, retrievedAt: schema.sources.retrievedAt, snippet: schema.sources.snippet })
    .from(schema.learningResources)
    .leftJoin(schema.sources, eq(schema.learningResources.sourceId, schema.sources.id))
    .where(eq(schema.learningResources.userId, userId))
    .orderBy(desc(schema.learningResources.createdAt))
    .all()
    .map((x) => ({ ...x.r, isFixture: x.isFixture ?? false, retrievedAt: x.retrievedAt ?? null, snippet: x.snippet ?? null }));
}

/** Find resources through the configured web search provider. URLs come only from real retrieval; each is recorded as a source. */
export async function searchResources(userId: string, skill: string) {
  const s = skill.trim();
  if (!s) throw badRequest("Enter a skill to search for.");
  const r = await webSearch(userId, `${s} tutorial OR course OR official documentation`, { maxResults: 6 });
  const db = getDb();
  const existing = new Set(db.select({ url: schema.learningResources.url, skill: schema.learningResources.skill }).from(schema.learningResources).where(eq(schema.learningResources.userId, userId)).all().map((x) => `${x.skill.toLowerCase()}|${x.url}`));
  const created: string[] = [];
  for (const h of r.hits.slice(0, 6)) {
    if (existing.has(`${s.toLowerCase()}|${h.url}`)) continue;
    const sourceId = recordSource(userId, { url: h.url, title: h.title, snippet: h.snippet, publishedAt: h.publishedAt, retrievedAt: r.retrievedAt, origin: "search", isFixture: r.isFixture });
    const id = newId();
    db.insert(schema.learningResources).values({ id, userId, skill: s, title: h.title.slice(0, 300), url: h.url, origin: "retrieved", sourceId, verifiedAt: r.retrievedAt, notes: null, createdAt: nowIso() }).run();
    created.push(id);
  }
  return { created: created.length, provider: r.provider, isFixture: r.isFixture, retrievedAt: r.retrievedAt };
}

export function addUserResource(userId: string, input: { skill: string; title: string; url?: string | null; notes?: string | null }) {
  const id = newId();
  getDb()
    .insert(schema.learningResources)
    .values({ id, userId, skill: input.skill.trim(), title: input.title.trim(), url: input.url || null, origin: "user", sourceId: null, verifiedAt: null, notes: input.notes ?? null, createdAt: nowIso() })
    .run();
  return getOwned(schema.learningResources, id, userId, "Resource");
}

/** Re-check that a resource link is reachable (safe fetch). Updates verifiedAt on success. */
export async function verifyResource(userId: string, id: string) {
  const r = getOwned(schema.learningResources, id, userId, "Resource");
  if (!r.url) throw badRequest("This resource has no link.");
  let ok = false;
  let message: string;
  try {
    const res = await safeFetch(r.url, { timeoutMs: 15000, maxBytes: 2 * 1024 * 1024 });
    ok = res.status >= 200 && res.status < 400;
    message = ok ? `Link reachable (HTTP ${res.status}).` : `Link returned HTTP ${res.status}.`;
  } catch (e) {
    message = e instanceof AppError ? e.message : "Could not reach the link.";
  }
  getDb().update(schema.learningResources).set({ verifiedAt: ok ? nowIso() : null }).where(eq(schema.learningResources.id, id)).run();
  return { ok, message, resource: getOwned(schema.learningResources, id, userId, "Resource") };
}

export function deleteResource(userId: string, id: string) {
  getOwned(schema.learningResources, id, userId, "Resource");
  getDb().delete(schema.learningResources).where(eq(schema.learningResources.id, id)).run();
}

