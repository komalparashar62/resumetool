import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "../../db";
import { newId, nowIso, truncate } from "../../util";
import { badRequest } from "../../errors";
import { audit } from "../../audit";
import { runStructured } from "../../ai/run";
import { system, untrusted } from "../../ai/prompts";
import { getOwned, findOwned } from "../ownership";
import { recordEvidenceRevision } from "../context";
import { latestPlanId } from "../outreach/jobContext";

export const PROMPT_VERSION = "feedback_suggest@1";
export const SUGGESTION_KINDS = ["evidence", "story", "prep_gap"] as const;
export type SuggestionKind = (typeof SUGGESTION_KINDS)[number];
export const OUTCOMES = ["passed", "rejected", "pending", "unknown"] as const;

type Feedback = typeof schema.interviewFeedback.$inferSelect;

export interface FeedbackInput {
  jobId?: string | null;
  applicationId?: string | null;
  interviewId?: string | null;
  round?: string | null;
  date?: string | null;
  questions?: { question: string; answer: string | null }[];
  employerFeedback?: string | null;
  userReflection?: string | null;
  outcome?: string | null;
  lessons?: string | null;
}

function checkRefs(userId: string, input: FeedbackInput) {
  if (input.jobId) getOwned(schema.jobs, input.jobId, userId, "Job");
  if (input.applicationId) getOwned(schema.applications, input.applicationId, userId, "Application");
  if (input.interviewId) getOwned(schema.interviews, input.interviewId, userId, "Interview");
}

export function listFeedback(userId: string, opts: { jobId?: string | null } = {}) {
  const db = getDb();
  const where = opts.jobId ? and(eq(schema.interviewFeedback.userId, userId), eq(schema.interviewFeedback.jobId, opts.jobId)) : eq(schema.interviewFeedback.userId, userId);
  const rows = db.select().from(schema.interviewFeedback).where(where).orderBy(desc(schema.interviewFeedback.date), desc(schema.interviewFeedback.createdAt)).all();
  const jobs = new Map(db.select({ id: schema.jobs.id, title: schema.jobs.title, companyName: schema.jobs.companyName }).from(schema.jobs).where(eq(schema.jobs.userId, userId)).all().map((j) => [j.id, j]));
  return rows.map((r) => ({ ...r, job: r.jobId ? (jobs.get(r.jobId) ?? null) : null }));
}

export function getFeedback(userId: string, id: string): Feedback {
  return getOwned(schema.interviewFeedback, id, userId, "Feedback");
}

const clean = (s: string | null | undefined) => (s?.trim() ? s.trim() : null);

export function createFeedback(userId: string, input: FeedbackInput) {
  checkRefs(userId, input);
  const now = nowIso();
  const id = newId();
  getDb()
    .insert(schema.interviewFeedback)
    .values({
      id,
      userId,
      jobId: input.jobId ?? null,
      applicationId: input.applicationId ?? null,
      interviewId: input.interviewId ?? null,
      round: clean(input.round),
      date: clean(input.date),
      questions: (input.questions ?? []).filter((q) => q.question.trim()).map((q) => ({ question: q.question.trim(), answer: clean(q.answer) })),
      employerFeedback: clean(input.employerFeedback),
      userReflection: clean(input.userReflection),
      outcome: clean(input.outcome) ?? "unknown",
      lessons: clean(input.lessons),
      suggestions: [],
      createdAt: now,
      updatedAt: now,
    })
    .run();
  audit(userId, "feedback.create", "interview_feedback", id, {});
  return getFeedback(userId, id);
}

/** Corrections edit only this feedback record; previously submitted materials are never touched. */
export function updateFeedback(userId: string, id: string, input: FeedbackInput) {
  const f = getFeedback(userId, id);
  checkRefs(userId, input);
  const patch: Partial<Feedback> = { updatedAt: nowIso() };
  if (input.jobId !== undefined) patch.jobId = input.jobId;
  if (input.applicationId !== undefined) patch.applicationId = input.applicationId;
  if (input.interviewId !== undefined) patch.interviewId = input.interviewId;
  if (input.round !== undefined) patch.round = clean(input.round);
  if (input.date !== undefined) patch.date = clean(input.date);
  if (input.questions !== undefined) patch.questions = input.questions.filter((q) => q.question.trim()).map((q) => ({ question: q.question.trim(), answer: clean(q.answer) }));
  if (input.employerFeedback !== undefined) patch.employerFeedback = clean(input.employerFeedback);
  if (input.userReflection !== undefined) patch.userReflection = clean(input.userReflection);
  if (input.outcome !== undefined) patch.outcome = clean(input.outcome) ?? "unknown";
  if (input.lessons !== undefined) patch.lessons = clean(input.lessons);
  getDb().update(schema.interviewFeedback).set(patch).where(eq(schema.interviewFeedback.id, f.id)).run();
  audit(userId, "feedback.update", "interview_feedback", f.id, {});
  return getFeedback(userId, f.id);
}

export function deleteFeedback(userId: string, id: string) {
  const f = getFeedback(userId, id);
  getDb().delete(schema.interviewFeedback).where(and(eq(schema.interviewFeedback.id, f.id), eq(schema.interviewFeedback.userId, userId))).run();
  audit(userId, "feedback.delete", "interview_feedback", f.id, {});
  return { ok: true };
}

const SuggestOut = z.object({ suggestions: z.array(z.object({ kind: z.enum(SUGGESTION_KINDS), text: z.string(), rationale: z.string() })) });

/** AI suggestions (drafts only). Nothing is created until the user asks. Previously created/dismissed items are kept. */
export async function suggestFromFeedback(userId: string, id: string) {
  const f = getFeedback(userId, id);
  const job = f.jobId ? findOwned(schema.jobs, f.jobId, userId) : null;
  const content = [
    `Round: ${f.round ?? "unknown"}; date: ${f.date ?? "unknown"}; outcome: ${f.outcome ?? "unknown"}`,
    "Questions and the candidate's answers:",
    ...f.questions.map((q, i) => `Q${i + 1}: ${q.question}\nA${i + 1}: ${q.answer ?? "(not recorded)"}`),
  ].join("\n");
  const prompt = [
    job ? `JOB: ${job.title}${job.companyName ? ` at ${job.companyName}` : ""}` : "JOB: not linked",
    untrusted("interview_record", content),
    untrusted("employer_feedback_direct_statements", f.employerFeedback ?? "(none recorded)"),
    untrusted("candidate_reflection", f.userReflection ?? "(none recorded)"),
    untrusted("lessons", f.lessons ?? "(none recorded)"),
  ].join("\n\n");
  const r = await runStructured(
    userId,
    {
      workflow: "feedback_suggest",
      schemaName: "feedback_suggest",
      system: system(
        "From this real interview record, suggest: (a) 'evidence' — a draft career claim the candidate demonstrated in their own answers (only what they stated; flag that it needs verification), (b) 'story' — a STAR story worth writing up from their answers, (c) 'prep_gap' — a concrete preparation task for the next interview. Keep employer statements and the candidate's own reflection distinct; never present a reflection as employer feedback. Never invent metrics or outcomes. These are suggestions for the user to review, not facts.",
      ),
      prompt,
      schema: SuggestOut,
      fixtureInput: { round: f.round, questionCount: f.questions.length, firstQuestion: f.questions[0]?.question ?? null, hasEmployerFeedback: !!f.employerFeedback, lessons: f.lessons },
    },
    { promptVersion: PROMPT_VERSION, jobId: f.jobId, validate: (d: z.infer<typeof SuggestOut>) => d.suggestions.filter((s) => !s.text.trim()).map(() => "empty suggestion text") },
  );
  const kept = f.suggestions.filter((s) => s.status !== "suggested");
  const fresh = r.data.suggestions.map((s) => ({ kind: s.kind, text: s.text.trim(), status: "suggested", rationale: s.rationale }));
  getDb()
    .update(schema.interviewFeedback)
    .set({ suggestions: [...kept, ...fresh], updatedAt: nowIso() })
    .where(eq(schema.interviewFeedback.id, f.id))
    .run();
  audit(userId, "feedback.suggest", "interview_feedback", f.id, { count: fresh.length });
  return { feedback: getFeedback(userId, f.id), model: r.model, isFixture: r.isFixture };
}

/**
 * Explicit user action: create a DRAFT evidence row, DRAFT story, or prep task from a suggestion (or from the user's
 * own text — the manual path). Drafts are never used as facts until approved in the Career profile.
 */
export function promoteSuggestion(userId: string, id: string, input: { kind: SuggestionKind; text?: string | null; suggestionIndex?: number | null }) {
  const f = getFeedback(userId, id);
  const sug = input.suggestionIndex != null ? f.suggestions[input.suggestionIndex] : null;
  if (input.suggestionIndex != null && !sug) throw badRequest("Suggestion not found");
  const text = (input.text?.trim() || sug?.text || "").trim();
  if (!text) throw badRequest("Text is required");
  const db = getDb();
  const now = nowIso();
  const label = `interview feedback${f.round ? ` (${f.round}` : ""}${f.date ? `${f.round ? ", " : " ("}${f.date}` : ""}${f.round || f.date ? ")" : ""}`;
  let created: { type: string; id: string };
  if (input.kind === "evidence") {
    const evId = newId();
    db.insert(schema.evidence)
      .values({ id: evId, userId, parentType: "general", kind: "achievement", claim: text, contribution: "unknown", supportingNote: `Draft from ${label}. Verify before approving.`, status: "draft", source: "feedback", createdAt: now, updatedAt: now })
      .run();
    const ev = db.select().from(schema.evidence).where(eq(schema.evidence.id, evId)).get()!;
    recordEvidenceRevision(userId, ev);
    created = { type: "evidence", id: evId };
  } else if (input.kind === "story") {
    const stId = newId();
    db.insert(schema.stories)
      .values({ id: stId, userId, title: truncate(text, 100), situation: text, tags: ["interview-feedback"], potentialQuestions: f.questions.map((q) => q.question).slice(0, 5), status: "draft", source: "feedback", createdAt: now, updatedAt: now })
      .run();
    created = { type: "story", id: stId };
  } else {
    const tId = newId();
    db.insert(schema.prepTasks)
      .values({ id: tId, userId, planId: latestPlanId(userId, f.jobId), jobId: f.jobId, taskKey: `feedback:${f.id}:${tId.slice(0, 8)}`, title: truncate(text, 200), description: `From ${label}.`, category: "practice", origin: "feedback", isInferred: false, sortOrder: 2000, createdAt: now, updatedAt: now })
      .run();
    created = { type: "prep_task", id: tId };
  }
  if (sug && input.suggestionIndex != null) {
    const suggestions = f.suggestions.map((s, i) => (i === input.suggestionIndex ? { ...s, status: "created", createdType: created.type, createdId: created.id } : s));
    db.update(schema.interviewFeedback).set({ suggestions, updatedAt: now }).where(eq(schema.interviewFeedback.id, f.id)).run();
  }
  audit(userId, "feedback.promote", created.type, created.id, { feedbackId: f.id });
  return { created, feedback: getFeedback(userId, f.id) };
}

export function dismissSuggestion(userId: string, id: string, index: number) {
  const f = getFeedback(userId, id);
  if (!f.suggestions[index]) throw badRequest("Suggestion not found");
  const suggestions = f.suggestions.map((s, i) => (i === index ? { ...s, status: "dismissed" } : s));
  getDb().update(schema.interviewFeedback).set({ suggestions, updatedAt: nowIso() }).where(eq(schema.interviewFeedback.id, f.id)).run();
  return getFeedback(userId, f.id);
}
