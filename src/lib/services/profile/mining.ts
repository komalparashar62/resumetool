import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "../../db";
import { newId, nowIso } from "../../util";
import { AppError, badRequest } from "../../errors";
import { audit } from "../../audit";
import { runStructured } from "../../ai/run";
import { system, untrusted } from "../../ai/prompts";
import { getOwned, findOwned } from "../ownership";
import { createRecord } from "./records";
import { classifyGapDeterministic, guardSuggestion, isConfirmedMetricValue, metricInText, MINING_FOCUSES, miningTopicKey, normalizeQuestion } from "./pure";

export const MINING_QUESTIONS_VERSION = "mining_questions@1";
export const MINING_PHRASING_VERSION = "mining_phrasing@1";

export type MiningTargetType = "requirement" | "project" | "experience";

export interface MiningTarget {
  targetType: MiningTargetType;
  targetId: string;
  label: string;
  /** Text describing the target for the AI prompt (untrusted portions wrapped). */
  promptContext: string;
  /** Plain description for the UI. */
  details: { label: string; value: string | null }[];
  job: { id: string; title: string; companyName: string | null } | null;
  defaultParent: { parentType: "project" | "experience" | "general"; parentId: string | null };
}

/** Load a mining target the user owns (404 otherwise). */
export function loadMiningTarget(userId: string, targetType: MiningTargetType, targetId: string): MiningTarget {
  if (targetType === "requirement") {
    const r = getOwned(schema.requirements, targetId, userId, "Requirement");
    const job = findOwned(schema.jobs, r.jobId, userId);
    const label = `Requirement: ${r.term}`;
    return {
      targetType,
      targetId,
      label,
      promptContext: [
        `Target: a job requirement the candidate wants to evidence.`,
        `Requirement term: ${r.term} (category: ${r.category}; ${r.mandatoryState}; priority ${r.priority})`,
        job ? `Job: ${job.title}${job.companyName ? ` at ${job.companyName}` : ""}` : "",
        r.quote ? untrusted("requirement_quote", r.quote) : "",
      ]
        .filter(Boolean)
        .join("\n"),
      details: [
        { label: "Requirement", value: r.term },
        { label: "Category", value: r.category },
        { label: "Mandatory", value: r.mandatoryState },
        { label: "Quote", value: r.quote },
        { label: "Job", value: job ? `${job.title}${job.companyName ? ` — ${job.companyName}` : ""}` : null },
      ],
      job: job ? { id: job.id, title: job.title, companyName: job.companyName } : null,
      defaultParent: { parentType: "general", parentId: null },
    };
  }
  if (targetType === "project") {
    const p = getOwned(schema.projects, targetId, userId, "Project");
    const fields: [string, string | null][] = [
      ["Status", p.projectStatus],
      ["Business problem", p.businessProblem],
      ["Domain", p.contextDomain],
      ["Users", p.users],
      ["Scope", p.scope],
      ["Personal role", p.personalRole],
      ["Ownership", p.ownership],
      ["Outcome", p.outcome],
    ];
    return {
      targetType,
      targetId,
      label: `Project: ${p.name}`,
      promptContext: `Target: one of the candidate's projects.\nProject name: ${p.name}\n${untrusted("project_notes", fields.map(([k, v]) => `${k}: ${v ?? "unknown"}`).join("\n"))}`,
      details: [{ label: "Project", value: p.name }, ...fields.map(([label, value]) => ({ label, value }))],
      job: null,
      defaultParent: { parentType: "project", parentId: p.id },
    };
  }
  if (targetType === "experience") {
    const e = getOwned(schema.experiences, targetId, userId, "Experience");
    return {
      targetType,
      targetId,
      label: `Role: ${e.title} at ${e.employer}`,
      promptContext: `Target: one of the candidate's roles.\nRole: ${e.title} at ${e.employer} (${e.startDate ?? "start unknown"} – ${e.isCurrent ? "present" : (e.endDate ?? "end unknown")})\n${untrusted("role_notes", e.description ?? "")}`,
      details: [
        { label: "Role", value: e.title },
        { label: "Employer", value: e.employer },
        { label: "Dates", value: `${e.startDate ?? "unknown"} – ${e.isCurrent ? "present" : (e.endDate ?? "unknown")}` },
        { label: "Description", value: e.description },
      ],
      job: null,
      defaultParent: { parentType: "experience", parentId: e.id },
    };
  }
  throw badRequest("Unsupported mining target");
}

export function listQuestions(userId: string, targetType?: string, targetId?: string) {
  const conds = [eq(schema.miningQuestions.userId, userId)];
  if (targetType) conds.push(eq(schema.miningQuestions.targetType, targetType));
  if (targetId) conds.push(eq(schema.miningQuestions.targetId, targetId));
  return getDb()
    .select()
    .from(schema.miningQuestions)
    .where(and(...conds))
    .orderBy(asc(schema.miningQuestions.createdAt))
    .all();
}

const FOCUS_ENUM = z.enum(["ownership", "scope", "outcome", "baseline", "challenge", "skill"]);
export const MiningQuestionsSchema = z.object({
  questions: z.array(z.object({ focus: FOCUS_ENUM, topic: z.string(), question: z.string() })),
});

const ANSWERED_STATES = new Set(["answered", "unknown", "not_measured"]);

/**
 * Generate focused questions for a target. Deterministic dedupe by topicKey and normalised text: previously
 * answered (or unknown / not measured) topics are never asked again; open questions are reused, not duplicated.
 */
export async function generateQuestions(userId: string, targetType: MiningTargetType, targetId: string) {
  const target = loadMiningTarget(userId, targetType, targetId);
  const existing = listQuestions(userId, targetType, targetId);
  const focuses = targetType === "requirement" ? [...MINING_FOCUSES, "skill"] : [...MINING_FOCUSES];
  const previous = existing.map((q) => `- [${q.answerState}] (${q.focus ?? "general"}) ${q.question}`).join("\n");
  const r = await runStructured(
    userId,
    {
      workflow: "mining_questions",
      schemaName: "mining_questions",
      system: system(
        `Ask the candidate up to ${focuses.length} short, focused questions that would let them document real, verifiable evidence for the target. ` +
          `One question per focus (${focuses.join(", ")}). ownership = what they personally owned vs the team; scope = size/users/systems; outcome = what changed; baseline = the starting point before; challenge = the hardest problem. ` +
          (targetType === "requirement" ? `skill = whether they have actually used this skill/tool at all, and where. ` : "") +
          `Never assume a project launched or that metrics exist. Do not repeat or rephrase any previously asked question. topic is a 1-3 word slug describing the question subject.`,
      ),
      prompt: `${target.promptContext}\n\nPreviously asked questions for this target (do not repeat):\n${previous || "(none)"}`,
      schema: MiningQuestionsSchema,
      fixtureInput: { targetLabel: target.label, focuses },
    },
    { promptVersion: MINING_QUESTIONS_VERSION, inputRefs: { targetType, targetId }, jobId: target.job?.id ?? null },
  );
  const keys = new Set(existing.map((q) => q.topicKey));
  const texts = new Set(existing.map((q) => normalizeQuestion(q.question)));
  const answeredFocus = new Set(existing.filter((q) => ANSWERED_STATES.has(q.answerState)).map((q) => q.focus));
  let created = 0;
  let skippedDuplicates = 0;
  const now = nowIso();
  for (const q of r.data.questions) {
    const text = q.question.trim();
    if (!text) continue;
    const key = miningTopicKey(targetType, targetId, q.focus, q.topic);
    const norm = normalizeQuestion(text);
    if (keys.has(key) || texts.has(norm) || answeredFocus.has(q.focus)) {
      skippedDuplicates++;
      continue;
    }
    keys.add(key);
    texts.add(norm);
    getDb()
      .insert(schema.miningQuestions)
      .values({ id: newId(), userId, targetType, targetId, topicKey: key, question: text.slice(0, 1000), focus: q.focus, answerState: "unanswered", createdAt: now, updatedAt: now })
      .run();
    created++;
  }
  audit(userId, "mining.questions", targetType, targetId, { created, skippedDuplicates });
  return { questions: listQuestions(userId, targetType, targetId), created, skippedDuplicates, isFixture: r.isFixture, model: r.model, promptVersion: r.promptVersion };
}

export const MiningPhrasingSchema = z.object({
  suggested_phrasing: z.string().nullable(),
  gap_type: z.enum(["missing_skill", "missing_documentation", "unknown"]),
  rationale: z.string(),
  contribution: z.enum(["individual", "team", "unknown"]),
  metric: z
    .object({ name: z.string().nullable(), value: z.string().nullable(), unit: z.string().nullable(), timeframe: z.string().nullable(), baseline: z.string().nullable() })
    .nullable(),
});

export interface AnswerResult {
  question: typeof schema.miningQuestions.$inferSelect;
  flags: string[];
  metric: { name: string | null; value: string | null; unit: string | null; timeframe: string | null; baseline: string | null } | null;
  contribution: "individual" | "team" | "unknown";
  rationale: string | null;
  ai: "succeeded" | "not_configured" | "failed" | "skipped";
  aiError: string | null;
  isFixture: boolean;
}

/** Record an answer (free text / unknown / not measured / skip) and suggest safe achievement phrasing. */
export async function answerQuestion(userId: string, questionId: string, input: { state: "answered" | "unknown" | "not_measured" | "skipped"; answer?: string | null }): Promise<AnswerResult> {
  const q = getOwned(schema.miningQuestions, questionId, userId, "Question");
  const answer = input.answer?.trim() || null;
  if (input.state === "answered" && !answer) throw badRequest("Enter an answer, or choose Unknown, Not measured or Skip");
  const db = getDb();
  const base = { answer: input.state === "answered" ? answer : null, answerState: input.state, updatedAt: nowIso() };
  if (input.state !== "answered") {
    db.update(schema.miningQuestions)
      .set({ ...base, suggestedPhrasing: null, gapType: input.state === "skipped" ? null : classifyGapDeterministic(input.state, null) })
      .where(eq(schema.miningQuestions.id, q.id))
      .run();
    return { question: getOwned(schema.miningQuestions, q.id, userId), flags: [], metric: null, contribution: "unknown", rationale: null, ai: "skipped", aiError: null, isFixture: false };
  }
  let suggestion: string | null = null;
  let gapType: string = classifyGapDeterministic("answered", answer);
  let flags: string[] = [];
  let metric: AnswerResult["metric"] = null;
  let contribution: AnswerResult["contribution"] = "unknown";
  let rationale: string | null = null;
  let ai: AnswerResult["ai"] = "succeeded";
  let aiError: string | null = null;
  let isFixture = false;
  try {
    let context = "";
    try {
      context = loadMiningTarget(userId, q.targetType as MiningTargetType, q.targetId ?? "").promptContext;
    } catch {
      context = "(target no longer available)";
    }
    const r = await runStructured(
      userId,
      {
        workflow: "mining_phrasing",
        schemaName: "mining_phrasing",
        system: system(
          `Turn the candidate's answer into ONE concise, factual achievement statement they could use on a resume, using only what the answer states. ` +
            `Never add numbers, percentages, user counts, dates or outcomes that are not in the answer. Never imply a launch, release or deployment unless the answer says so. ` +
            `If the answer shows the candidate lacks the skill/experience, set gap_type=missing_skill and suggested_phrasing=null. If they have the experience but lack data or documentation, gap_type=missing_documentation. ` +
            `contribution: individual only if the answer says they did it personally; team if it was a team effort; else unknown. metric only if the answer states an exact value.`,
        ),
        prompt: `${context}\n\nQuestion (${q.focus ?? "general"}): ${q.question}\n\nCandidate answer:\n${untrusted("answer", answer)}`,
        schema: MiningPhrasingSchema,
        fixtureInput: { question: q.question, answer, focus: q.focus },
      },
      { promptVersion: MINING_PHRASING_VERSION, inputRefs: { questionId: q.id } },
    );
    isFixture = r.isFixture;
    const guarded = guardSuggestion(r.data.suggested_phrasing, answer!);
    suggestion = guarded.text;
    flags = guarded.flags;
    gapType = r.data.gap_type;
    contribution = r.data.contribution;
    rationale = r.data.rationale;
    if (r.data.metric) {
      const m = r.data.metric;
      const valueOk = m.value && isConfirmedMetricValue(m.value) && metricInText(answer!, m.value);
      if (m.value && !valueOk) flags.push(`Removed metric value "${m.value}" — it does not appear in your answer`);
      const baselineOk = m.baseline && metricInText(answer!, m.baseline);
      metric = valueOk ? { name: m.name, value: m.value, unit: m.unit, timeframe: m.timeframe && metricInText(answer!, m.timeframe) ? m.timeframe : null, baseline: baselineOk ? m.baseline : null } : null;
    }
  } catch (e) {
    const notConfigured = e instanceof AppError && e.code === "provider_not_configured";
    ai = notConfigured ? "not_configured" : "failed";
    aiError = e instanceof Error ? e.message : String(e);
  }
  db.update(schema.miningQuestions)
    .set({ ...base, suggestedPhrasing: suggestion, gapType })
    .where(eq(schema.miningQuestions.id, q.id))
    .run();
  audit(userId, "mining.answer", "mining_question", q.id, { state: input.state, ai });
  return { question: getOwned(schema.miningQuestions, q.id, userId), flags, metric, contribution, rationale, ai, aiError, isFixture };
}

/** Create a DRAFT evidence item (source "mining") from an answered question. Approval is a separate explicit step. */
export function createEvidenceFromQuestion(userId: string, questionId: string, input: Record<string, any>) {
  const q = getOwned(schema.miningQuestions, questionId, userId, "Question");
  if (q.answerState !== "answered") throw badRequest("Answer the question before creating evidence from it");
  let parent: { parentType: string; parentId: string | null } = { parentType: "general", parentId: null };
  try {
    parent = loadMiningTarget(userId, q.targetType as MiningTargetType, q.targetId ?? "").defaultParent;
  } catch {}
  const values = { ...input };
  if (!values.parentType) {
    values.parentType = parent.parentType;
    values.parentId = parent.parentId;
  }
  const hasMetric = !!(values.metricName || values.metricUnit || values.metricValue);
  const uncertain = hasMetric && !isConfirmedMetricValue(values.metricValue) ? ["metricValue"] : [];
  if (typeof values.claim === "string" && values.claim.includes("[number removed")) throw badRequest("Remove the “[number removed …]” markers from the claim before saving");
  const ev = createRecord(userId, "evidence", values, { source: "mining", status: "draft", uncertainFields: uncertain, sourceSpan: q.answer });
  getDb().update(schema.miningQuestions).set({ draftEvidenceId: ev.id, updatedAt: nowIso() }).where(eq(schema.miningQuestions.id, q.id)).run();
  return { evidence: ev, question: getOwned(schema.miningQuestions, q.id, userId) };
}
