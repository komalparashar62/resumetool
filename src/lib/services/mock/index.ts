import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "../../db";
import type { RubricScore } from "../../db/schema";
import { newId, nowIso, sha256, truncate } from "../../util";
import { AppError, badRequest, conflict } from "../../errors";
import { audit } from "../../audit";
import { runStructured } from "../../ai/run";
import { system, untrusted } from "../../ai/prompts";
import { getOwned, findOwned } from "../ownership";
import { latestPlanId } from "../outreach/jobContext";
import {
  RUBRIC_DIMENSIONS,
  averageRubric,
  deterministicImprovements,
  isRepeatQuestion,
  judgementViolations,
  latestAttempts,
  validateRubric,
  type RubricDimension,
} from "../../mock/rubric";

type Session = typeof schema.mockSessions.$inferSelect;
type Turn = typeof schema.mockTurns.$inferSelect;

export const PROMPT_VERSIONS = { question: "mock_question@1", evaluate: "mock_evaluate@1", summary: "mock_summary@1" };

export interface StartInput {
  role: string;
  round: string;
  difficulty: string;
  totalQuestions: number;
  jobId?: string | null;
  companyFocus?: boolean;
}

export function listSessions(userId: string) {
  const db = getDb();
  const sessions = db.select().from(schema.mockSessions).where(eq(schema.mockSessions.userId, userId)).orderBy(desc(schema.mockSessions.updatedAt)).all();
  const ids = sessions.map((s) => s.id);
  const turns = ids.length ? db.select({ sessionId: schema.mockTurns.sessionId, idx: schema.mockTurns.idx, answer: schema.mockTurns.answer }).from(schema.mockTurns).where(inArray(schema.mockTurns.sessionId, ids)).all() : [];
  const jobs = new Map(db.select({ id: schema.jobs.id, title: schema.jobs.title, companyName: schema.jobs.companyName }).from(schema.jobs).where(eq(schema.jobs.userId, userId)).all().map((j) => [j.id, j]));
  return sessions.map((s) => ({
    ...s,
    answeredCount: new Set(turns.filter((t) => t.sessionId === s.id && t.answer?.trim()).map((t) => t.idx)).size,
    job: s.jobId ? (jobs.get(s.jobId) ?? null) : null,
  }));
}

function getSession(userId: string, id: string): Session {
  return getOwned(schema.mockSessions, id, userId, "Mock interview");
}

function turnsOf(userId: string, sessionId: string): Turn[] {
  return getDb()
    .select()
    .from(schema.mockTurns)
    .where(and(eq(schema.mockTurns.userId, userId), eq(schema.mockTurns.sessionId, sessionId)))
    .orderBy(asc(schema.mockTurns.idx), asc(schema.mockTurns.attempt))
    .all();
}

function getTurn(userId: string, sessionId: string, turnId: string): Turn {
  const t = getOwned(schema.mockTurns, turnId, userId, "Question");
  if (t.sessionId !== sessionId) throw new AppError("not_found", "Question not found", 404);
  return t;
}

export function getSessionDetail(userId: string, id: string) {
  const session = getSession(userId, id);
  const turns = turnsOf(userId, id);
  const latest = latestAttempts(turns);
  const current = latest.find((t) => t.idx === session.currentIndex) ?? null;
  const job = session.jobId ? findOwned(schema.jobs, session.jobId, userId) : null;
  const averages = averageRubric(latest.filter((t) => t.rubric.length).map((t) => t.rubric));
  return {
    session,
    turns,
    current,
    job: job ? { id: job.id, title: job.title, companyName: job.companyName } : null,
    averages,
    canAskNext: session.status === "active" && (!current || !!current.answer?.trim()) && (current ? session.currentIndex + 1 < session.totalQuestions : session.currentIndex < session.totalQuestions),
  };
}

function companyFindings(userId: string, jobId: string): string[] {
  const rv = getDb()
    .select()
    .from(schema.researchVersions)
    .where(and(eq(schema.researchVersions.userId, userId), eq(schema.researchVersions.jobId, jobId), inArray(schema.researchVersions.status, ["succeeded", "partial"])))
    .orderBy(desc(schema.researchVersions.createdAt))
    .get();
  if (!rv) return [];
  return rv.findings.filter((f) => !f.stale).slice(0, 15).map((f) => `[${f.type}] ${f.claim}`);
}

const QuestionOut = z.object({ question: z.string(), category: z.string() });

async function generateQuestion(userId: string, session: Session, previous: string[]) {
  const job = session.jobId ? findOwned(schema.jobs, session.jobId, userId) : null;
  const findings = session.companyFocus && job ? companyFindings(userId, job.id) : [];
  const prompt = [
    `ROLE: ${session.role}`,
    `ROUND: ${session.round}`,
    `DIFFICULTY: ${session.difficulty}`,
    `QUESTION ${previous.length + 1} OF ${session.totalQuestions}`,
    job ? `TARGET JOB: ${job.title}${job.companyName ? ` at ${job.companyName}` : ""}` : "",
    findings.length ? untrusted("company_research_findings", findings.join("\n")) : session.companyFocus ? "COMPANY FOCUS requested but no saved research is available; ask role-relevant questions without company-specific claims." : "",
    previous.length ? `ALREADY ASKED (do not repeat or paraphrase):\n${previous.map((q, i) => `${i + 1}. ${q}`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return runStructured(
    userId,
    {
      workflow: "mock_question",
      schemaName: "mock_question",
      system: system("You are a professional interviewer running a text mock interview. Ask exactly ONE realistic interview question appropriate to the role, round and difficulty. Do not repeat earlier questions. If company research is provided, you may reference it, but never invent company facts."),
      prompt,
      schema: QuestionOut,
      fixtureInput: { role: session.role, round: session.round, difficulty: session.difficulty, index: previous.length, previousQuestions: previous, company: job?.companyName ?? null, findingsCount: findings.length },
    },
    {
      promptVersion: PROMPT_VERSIONS.question,
      jobId: session.jobId,
      validate: (d: z.infer<typeof QuestionOut>) => [...(!d.question.trim() ? ["question is empty"] : []), ...(isRepeatQuestion(d.question, previous) ? ["question repeats an earlier question"] : [])],
    },
  );
}

/** Create a session. The first question is requested separately (so a provider failure never loses the session). */
export function startSession(userId: string, input: StartInput) {
  if (input.jobId) getOwned(schema.jobs, input.jobId, userId, "Job");
  const now = nowIso();
  const id = newId();
  getDb()
    .insert(schema.mockSessions)
    .values({
      id,
      userId,
      jobId: input.jobId ?? null,
      role: input.role.trim(),
      round: input.round,
      difficulty: input.difficulty,
      totalQuestions: input.totalQuestions,
      companyFocus: !!input.companyFocus && !!input.jobId,
      status: "active",
      currentIndex: 0,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  audit(userId, "mock.start", "mock_session", id, { round: input.round, difficulty: input.difficulty, total: input.totalQuestions });
  return getSessionDetail(userId, id);
}

function touch(sessionId: string, patch: Partial<Session> = {}) {
  getDb().update(schema.mockSessions).set({ ...patch, updatedAt: nowIso() }).where(eq(schema.mockSessions.id, sessionId)).run();
}

/**
 * Ask the next question: AI-generated (`mock_question`) or a question the user types (manual path).
 * The index only advances once a question exists, so a failed generation changes nothing.
 */
export async function nextQuestion(userId: string, sessionId: string, input: { question?: string | null } = {}) {
  const session = getSession(userId, sessionId);
  if (session.status !== "active") throw conflict(session.status === "paused" ? "Resume the session first" : "This session has ended");
  const turns = turnsOf(userId, sessionId);
  const latest = latestAttempts(turns);
  const current = latest.find((t) => t.idx === session.currentIndex);
  let target = session.currentIndex;
  if (current) {
    if (!current.answer?.trim()) throw conflict("Answer the current question first (or retry it)");
    target = session.currentIndex + 1;
  }
  if (target >= session.totalQuestions) throw conflict("All questions in this session have been asked. End the session to see your summary.");
  const previous = latest.map((t) => t.question);
  let question: string;
  let category: string | null = null;
  let model: string | null = null;
  let promptVersion: string | null = "manual";
  if (input.question?.trim()) {
    question = input.question.trim();
    category = "user_provided";
  } else {
    const r = await generateQuestion(userId, session, previous);
    question = r.data.question.trim();
    category = r.data.category;
    model = r.model;
    promptVersion = r.promptVersion;
  }
  const now = nowIso();
  getDb()
    .insert(schema.mockTurns)
    .values({ id: newId(), userId, sessionId, idx: target, question, category, attempt: 1, evaluationStatus: "pending", createdAt: now, updatedAt: now })
    .run();
  touch(sessionId, { currentIndex: target, ...(model ? { model, promptVersion } : {}) });
  return getSessionDetail(userId, sessionId);
}

const EvalOut = z.object({
  rubric: z.array(z.object({ dimension: z.enum(RUBRIC_DIMENSIONS), score: z.number(), reason: z.string(), improvement: z.string() })),
  overall_note: z.string(),
  followup_question: z.string(),
});

/** Evaluate a saved answer with `mock_evaluate`. On failure the answer stays saved and the turn is marked failed. */
export async function evaluateTurn(userId: string, sessionId: string, turnId: string) {
  const session = getSession(userId, sessionId);
  const turn = getTurn(userId, sessionId, turnId);
  if (!turn.answer?.trim()) throw badRequest("Save an answer before requesting evaluation");
  const prompt = [`ROLE: ${session.role}`, `ROUND: ${session.round}`, `DIFFICULTY: ${session.difficulty}`, `QUESTION: ${turn.question}`, untrusted("candidate_answer", turn.answer)].join("\n");
  try {
    const r = await runStructured(
      userId,
      {
        workflow: "mock_evaluate",
        schemaName: "mock_evaluate",
        system: system(
          "Evaluate the written interview answer against six rubric dimensions: relevance, structure, reasoning, clarity, evidence, product_thinking. For each give an integer score 1-5, a specific reason quoting or referencing the answer, and one actionable improvement. Then write one follow-up question an interviewer would ask. Judge only the text of the answer: no personality judgements, no inferences about confidence, voice or audio, and no hiring probability or outcome prediction.",
        ),
        prompt,
        schema: EvalOut,
        fixtureInput: { question: turn.question, answerLength: turn.answer.length, answerWords: turn.answer.trim().split(/\s+/).length },
      },
      {
        promptVersion: PROMPT_VERSIONS.evaluate,
        jobId: session.jobId,
        validate: (d: z.infer<typeof EvalOut>) => [...validateRubric(d.rubric), ...judgementViolations([d.overall_note, ...d.rubric.flatMap((x) => [x.reason, x.improvement])])],
      },
    );
    const order = (d: string) => RUBRIC_DIMENSIONS.indexOf(d as RubricDimension);
    const rubric: RubricScore[] = [...r.data.rubric].sort((a, b) => order(a.dimension) - order(b.dimension)).map((x) => ({ dimension: x.dimension, score: x.score, reason: x.reason, improvement: x.improvement }));
    getDb()
      .update(schema.mockTurns)
      .set({ rubric, overallNote: r.data.overall_note, followupQuestion: r.data.followup_question.trim() || null, evaluationStatus: "evaluated", updatedAt: nowIso() })
      .where(eq(schema.mockTurns.id, turn.id))
      .run();
    touch(sessionId, { model: r.model, promptVersion: r.promptVersion });
    return { ...getSessionDetail(userId, sessionId), evaluationError: null as null | { code: string; message: string } };
  } catch (err) {
    getDb().update(schema.mockTurns).set({ evaluationStatus: "failed", updatedAt: nowIso() }).where(eq(schema.mockTurns.id, turn.id)).run();
    const e = err instanceof AppError ? { code: err.code, message: err.message } : { code: "evaluation_failed", message: err instanceof Error ? err.message : String(err) };
    return { ...getSessionDetail(userId, sessionId), evaluationError: e };
  }
}

/** Save the answer FIRST (so it survives provider failure), then try to evaluate it. */
export async function submitAnswer(userId: string, sessionId: string, turnId: string, input: { answer: string; evaluate?: boolean }) {
  const session = getSession(userId, sessionId);
  if (session.status === "completed") throw conflict("This session has ended");
  const turn = getTurn(userId, sessionId, turnId);
  getDb().update(schema.mockTurns).set({ answer: input.answer, rubric: [], overallNote: null, followupQuestion: null, followupAnswer: null, evaluationStatus: "pending", updatedAt: nowIso() }).where(eq(schema.mockTurns.id, turn.id)).run();
  touch(sessionId);
  if (input.evaluate === false) return { ...getSessionDetail(userId, sessionId), evaluationError: null };
  return evaluateTurn(userId, sessionId, turnId);
}

export function saveFollowupAnswer(userId: string, sessionId: string, turnId: string, answer: string) {
  getSession(userId, sessionId);
  const turn = getTurn(userId, sessionId, turnId);
  if (!turn.followupQuestion) throw badRequest("This question has no follow-up yet");
  getDb().update(schema.mockTurns).set({ followupAnswer: answer, updatedAt: nowIso() }).where(eq(schema.mockTurns.id, turn.id)).run();
  touch(sessionId);
  return getSessionDetail(userId, sessionId);
}

/** Manual path: the user scores their own answer against the same rubric (works without AI). */
export function selfReview(userId: string, sessionId: string, turnId: string, input: { rubric: RubricScore[]; note?: string | null }) {
  getSession(userId, sessionId);
  const turn = getTurn(userId, sessionId, turnId);
  if (!turn.answer?.trim()) throw badRequest("Save an answer before reviewing it");
  const errs = validateRubric(input.rubric);
  if (errs.length) throw badRequest("Complete every rubric dimension with a score from 1 to 5, a reason and an improvement", errs);
  const order = (d: string) => RUBRIC_DIMENSIONS.indexOf(d as RubricDimension);
  getDb()
    .update(schema.mockTurns)
    .set({ rubric: [...input.rubric].sort((a, b) => order(a.dimension) - order(b.dimension)), overallNote: input.note?.trim() ? `Self-review: ${input.note.trim()}` : "Self-review", evaluationStatus: "self_reviewed", updatedAt: nowIso() })
    .where(eq(schema.mockTurns.id, turn.id))
    .run();
  touch(sessionId);
  return getSessionDetail(userId, sessionId);
}

/** Retry a question: a new attempt for the same index (earlier attempts are kept). */
export function retryQuestion(userId: string, sessionId: string, turnId: string) {
  const session = getSession(userId, sessionId);
  if (session.status !== "active") throw conflict("Resume the session to retry a question");
  const turn = getTurn(userId, sessionId, turnId);
  const maxAttempt = turnsOf(userId, sessionId)
    .filter((t) => t.idx === turn.idx)
    .reduce((m, t) => Math.max(m, t.attempt), 0);
  const now = nowIso();
  getDb()
    .insert(schema.mockTurns)
    .values({ id: newId(), userId, sessionId, idx: turn.idx, question: turn.question, category: turn.category, attempt: maxAttempt + 1, evaluationStatus: "pending", createdAt: now, updatedAt: now })
    .run();
  touch(sessionId, { currentIndex: turn.idx });
  return getSessionDetail(userId, sessionId);
}

export function pauseSession(userId: string, sessionId: string) {
  const s = getSession(userId, sessionId);
  if (s.status !== "active") throw conflict("Only an active session can be paused");
  touch(sessionId, { status: "paused" });
  return getSessionDetail(userId, sessionId);
}

export function resumeSession(userId: string, sessionId: string) {
  const s = getSession(userId, sessionId);
  if (s.status !== "paused" && s.status !== "active") throw conflict("This session has ended");
  touch(sessionId, { status: "active" });
  return getSessionDetail(userId, sessionId);
}

const SummaryOut = z.object({ top_improvements: z.array(z.object({ dimension: z.enum(RUBRIC_DIMENSIONS), text: z.string() })), summary_note: z.string() });

/** End the session: averages computed in code; top improvements from `mock_summary` or a deterministic fallback. */
export async function endSession(userId: string, sessionId: string) {
  const s = getSession(userId, sessionId);
  if (s.status === "completed" && s.summary) return getSessionDetail(userId, sessionId);
  const latest = latestAttempts(turnsOf(userId, sessionId));
  const scored = latest.filter((t) => t.rubric.length);
  const rubrics = scored.map((t) => t.rubric);
  const averages = averageRubric(rubrics);
  let improvements = deterministicImprovements(rubrics);
  let note: string | null = null;
  let source: "ai" | "deterministic" = "deterministic";
  let summaryError: string | null = null;
  let model: string | null = null;
  if (rubrics.length) {
    const candidates = scored.flatMap((t) => t.rubric.map((r) => `${r.dimension} (${r.score}/5 on Q${t.idx + 1}): ${r.improvement}`));
    try {
      const r = await runStructured(
        userId,
        {
          workflow: "mock_summary",
          schemaName: "mock_summary",
          system: system("Summarise the practice session for the candidate. Choose 3-5 top improvement areas, each based on the provided rubric improvements, phrased as concrete practice tasks. Do not judge personality or predict hiring outcomes. Do not compute scores."),
          prompt: [
            `ROLE: ${s.role}; ROUND: ${s.round}; DIFFICULTY: ${s.difficulty}`,
            `AVERAGES (computed): ${Object.entries(averages.dimensions)
              .map(([d, v]) => `${d}=${v.average ?? "n/a"}`)
              .join(", ")}`,
            untrusted("rubric_improvements", candidates.join("\n")),
          ].join("\n"),
          schema: SummaryOut,
          fixtureInput: { improvements: improvements, averages: averages.dimensions },
        },
        { promptVersion: PROMPT_VERSIONS.summary, jobId: s.jobId, validate: (d: z.infer<typeof SummaryOut>) => judgementViolations([d.summary_note, ...d.top_improvements.map((x) => x.text)]) },
      );
      if (r.data.top_improvements.length) improvements = r.data.top_improvements.slice(0, 5);
      note = r.data.summary_note;
      source = "ai";
      model = r.model;
    } catch (err) {
      summaryError = err instanceof Error ? err.message : String(err);
    }
  }
  const summary = {
    averages,
    answeredCount: latest.filter((t) => t.answer?.trim()).length,
    askedCount: latest.length,
    evaluatedCount: scored.filter((t) => t.evaluationStatus === "evaluated").length,
    selfReviewedCount: scored.filter((t) => t.evaluationStatus === "self_reviewed").length,
    improvements,
    note,
    source,
    summaryError,
    endedAt: nowIso(),
  };
  touch(sessionId, { status: "completed", summary, ...(model ? { model, promptVersion: PROMPT_VERSIONS.summary } : {}) });
  audit(userId, "mock.end", "mock_session", sessionId, { answered: summary.answeredCount, source });
  return getSessionDetail(userId, sessionId);
}

/** Transfer selected practice items into prep_tasks (origin "mock"); duplicates are skipped. */
export function transferToPlan(userId: string, sessionId: string, items: { title: string; description?: string | null }[]) {
  const s = getSession(userId, sessionId);
  if (!items.length) throw badRequest("Select at least one item to add to your plan");
  const db = getDb();
  const planId = latestPlanId(userId, s.jobId);
  const existing = new Set(
    db
      .select({ k: schema.prepTasks.taskKey })
      .from(schema.prepTasks)
      .where(and(eq(schema.prepTasks.userId, userId), eq(schema.prepTasks.origin, "mock")))
      .all()
      .map((r) => r.k),
  );
  const now = nowIso();
  const created: string[] = [];
  let skipped = 0;
  items.forEach((it, i) => {
    const title = truncate(it.title.trim(), 200);
    const key = `mock:${sessionId}:${sha256(title.toLowerCase()).slice(0, 16)}`;
    if (existing.has(key)) {
      skipped++;
      return;
    }
    existing.add(key);
    const id = newId();
    db.insert(schema.prepTasks)
      .values({
        id,
        userId,
        planId,
        jobId: s.jobId,
        taskKey: key,
        title,
        description: it.description?.trim() || `From mock interview practice (${s.role}, ${s.round}).`,
        category: "practice",
        origin: "mock",
        isInferred: false,
        sortOrder: 1000 + i,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    created.push(id);
  });
  audit(userId, "mock.transfer_tasks", "mock_session", sessionId, { created: created.length, skipped });
  const tasks = created.length ? db.select().from(schema.prepTasks).where(inArray(schema.prepTasks.id, created)).all() : [];
  return { tasks, skipped, planId };
}

export function deleteSession(userId: string, sessionId: string) {
  getSession(userId, sessionId);
  getDb().delete(schema.mockSessions).where(and(eq(schema.mockSessions.id, sessionId), eq(schema.mockSessions.userId, userId))).run();
  audit(userId, "mock.delete", "mock_session", sessionId, {});
  return { ok: true };
}
