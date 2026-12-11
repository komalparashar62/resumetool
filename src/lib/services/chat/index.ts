import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "../../db";
import { AppError, badRequest, notFound } from "../../errors";
import { newId, nowIso, truncate } from "../../util";
import { audit } from "../../audit";
import { runStructured } from "../../ai/run";
import { system, untrusted } from "../../ai/prompts";
import { IdMap, formatContextForPrompt, loadApprovedContext, recordEvidenceRevision } from "../context";
import { getOwned, findOwned } from "../ownership";

export const CITATION_TYPES = ["evidence", "story", "job", "requirement", "feedback", "source"] as const;
const CITATION_PREFIX: Record<(typeof CITATION_TYPES)[number], string> = { evidence: "EV", story: "ST", job: "J", requirement: "R", feedback: "FB", source: "S" };
export const PROPOSAL_TYPES = ["evidence_draft", "story_draft", "preference_note"] as const;
/** Pseudo-citation recording the model + prompt version on the assistant row (chat_messages has no model columns). */
export const GENERATED_BY = "generated_by";

const PayloadSchema = z.object({
  claim: z.string().nullable(),
  title: z.string().nullable(),
  situation: z.string().nullable(),
  task: z.string().nullable(),
  action: z.string().nullable(),
  result: z.string().nullable(),
  note: z.string().nullable(),
  skillNames: z.array(z.string()),
  rationale: z.string().nullable(),
});
const ChatOut = z.object({
  answer: z.string(),
  citations: z.array(z.object({ type: z.enum(CITATION_TYPES), alias: z.string() })),
  proposed_updates: z.array(z.object({ type: z.enum(PROPOSAL_TYPES), payload: PayloadSchema })),
});
export type ChatOutput = z.infer<typeof ChatOut>;
const PROMPT_VERSION = "career_chat@1";

export function listThreads(userId: string) {
  return getDb()
    .select({ t: schema.chatThreads, jobTitle: schema.jobs.title, companyName: schema.jobs.companyName })
    .from(schema.chatThreads)
    .leftJoin(schema.jobs, eq(schema.chatThreads.jobId, schema.jobs.id))
    .where(eq(schema.chatThreads.userId, userId))
    .orderBy(desc(schema.chatThreads.updatedAt))
    .all()
    .map((r) => ({ ...r.t, jobTitle: r.jobTitle ?? null, companyName: r.companyName ?? null }));
}

export function createThread(userId: string, input: { title?: string | null; jobId?: string | null }) {
  if (input.jobId) getOwned(schema.jobs, input.jobId, userId, "Job");
  const now = nowIso();
  const id = newId();
  getDb()
    .insert(schema.chatThreads)
    .values({ id, userId, title: input.title?.trim() || "New conversation", jobId: input.jobId ?? null, createdAt: now, updatedAt: now })
    .run();
  return getOwned(schema.chatThreads, id, userId, "Conversation");
}

export function updateThread(userId: string, id: string, patch: { title?: string; jobId?: string | null }) {
  getOwned(schema.chatThreads, id, userId, "Conversation");
  if (patch.jobId) getOwned(schema.jobs, patch.jobId, userId, "Job");
  const set: Partial<typeof schema.chatThreads.$inferInsert> = { updatedAt: nowIso() };
  if (patch.title !== undefined) set.title = patch.title;
  if (patch.jobId !== undefined) set.jobId = patch.jobId;
  getDb().update(schema.chatThreads).set(set).where(eq(schema.chatThreads.id, id)).run();
  return getOwned(schema.chatThreads, id, userId, "Conversation");
}

export function deleteThread(userId: string, id: string) {
  getOwned(schema.chatThreads, id, userId, "Conversation");
  getDb().delete(schema.chatThreads).where(eq(schema.chatThreads.id, id)).run();
}

function messages(userId: string, threadId: string) {
  return getDb()
    .select()
    .from(schema.chatMessages)
    .where(and(eq(schema.chatMessages.userId, userId), eq(schema.chatMessages.threadId, threadId)))
    .orderBy(asc(schema.chatMessages.createdAt))
    .all();
}

export function getThread(userId: string, id: string) {
  const thread = getOwned(schema.chatThreads, id, userId, "Conversation");
  const msgs = messages(userId, id);
  const sourceIds = [...new Set(msgs.flatMap((m) => m.citations.filter((c) => c.type === "source").map((c) => c.id)))];
  const sources = sourceIds.length ? getDb().select({ id: schema.sources.id, url: schema.sources.url, isFixture: schema.sources.isFixture }).from(schema.sources).where(and(eq(schema.sources.userId, userId), inArray(schema.sources.id, sourceIds))).all() : [];
  const srcMap = new Map(sources.map((s) => [s.id, s]));
  const job = thread.jobId ? findOwned(schema.jobs, thread.jobId, userId) : null;
  return {
    thread: { ...thread, jobTitle: job?.title ?? null, companyName: job?.companyName ?? null },
    messages: msgs.map((m) => {
      const gen = m.citations.find((c) => c.type === GENERATED_BY);
      return {
        ...m,
        model: gen?.id ?? null,
        promptVersion: gen?.label ?? null,
        isFixture: gen?.id === "test-fixture",
        citations: m.citations.filter((c) => c.type !== GENERATED_BY).map((c) => (c.type === "source" ? { ...c, url: srcMap.get(c.id)?.url ?? null } : { ...c, url: null })),
      };
    }),
  };
}

/** Build the scoped context: approved profile facts, the optional selected job, interview feedback and research sources. */
function buildContext(userId: string, jobId: string | null) {
  const ids = new IdMap();
  const ctx = loadApprovedContext(userId);
  const facts = formatContextForPrompt(ctx, ids, { includeStories: true });
  const labels = new Map<string, { type: string; label: string }>();
  for (const e of ctx.evidence) labels.set(e.id, { type: "evidence", label: truncate(e.claim, 120) });
  for (const s of ctx.stories) labels.set(s.id, { type: "story", label: truncate(s.title, 120) });
  const db = getDb();
  const parts: string[] = [];
  let jobAlias: string | null = null;
  const requirementAliases: string[] = [];
  const feedbackAliases: string[] = [];
  const sourceAliases: string[] = [];
  if (jobId) {
    const job = getOwned(schema.jobs, jobId, userId, "Job");
    jobAlias = ids.alias(job.id, "J");
    labels.set(job.id, { type: "job", label: `${job.title}${job.companyName ? ` — ${job.companyName}` : ""}` });
    const analysis = db.select().from(schema.analysisVersions).where(and(eq(schema.analysisVersions.userId, userId), eq(schema.analysisVersions.jobId, job.id))).orderBy(desc(schema.analysisVersions.version)).get();
    const jdv = analysis?.jdVersionId ?? job.currentJdVersionId;
    const reqs = jdv ? db.select().from(schema.requirements).where(and(eq(schema.requirements.userId, userId), eq(schema.requirements.jdVersionId, jdv), eq(schema.requirements.excluded, false))).all() : [];
    const matchRows = analysis ? db.select().from(schema.matches).where(and(eq(schema.matches.userId, userId), eq(schema.matches.analysisVersionId, analysis.id))).all() : [];
    const matchBy = new Map(matchRows.map((m) => [m.requirementId, m]));
    const reqLines = reqs.slice(0, 60).map((r) => {
      const a = ids.alias(r.id, "R");
      requirementAliases.push(a);
      labels.set(r.id, { type: "requirement", label: truncate(r.term, 100) });
      const m = matchBy.get(r.id);
      return `[${a}] ${r.term} (${r.category}; ${r.mandatoryState}${m ? `; match: ${m.state}${m.evidenceIds.length ? ` via ${m.evidenceIds.map((e) => ids.aliasOf(e)).filter(Boolean).join(",")}` : ""}` : ""})`;
    });
    parts.push(
      `SELECTED SAVED JOB [${jobAlias}]: ${job.title}${job.companyName ? ` at ${job.companyName}` : ""}${job.locationText ? `, ${job.locationText}` : ""}; tracker status: ${job.status}`,
      analysis
        ? `LATEST ANALYSIS (v${analysis.version}${analysis.stale ? ", STALE" : ""}): fit score ${analysis.fitScore ?? "not enough evidence"}; recommendation: ${analysis.recommendation ?? "none"}${analysis.recommendationReason ? ` — ${analysis.recommendationReason}` : ""}\nStrengths: ${analysis.strengths.join("; ") || "-"}\nGaps: ${analysis.gaps.join("; ") || "-"}\nUnknowns: ${analysis.unknowns.join("; ") || "-"}`
        : "No analysis has been run for this job yet.",
      `REQUIREMENTS:\n${untrusted("job_requirements", reqLines.join("\n") || "(none extracted)")}`,
    );
    const research = db.select().from(schema.researchVersions).where(and(eq(schema.researchVersions.userId, userId), eq(schema.researchVersions.jobId, job.id))).orderBy(desc(schema.researchVersions.version)).get();
    if (research?.sourceIds.length) {
      const srcs = db.select().from(schema.sources).where(and(eq(schema.sources.userId, userId), inArray(schema.sources.id, research.sourceIds.slice(0, 10)))).all();
      const lines = srcs.map((s) => {
        const a = ids.alias(s.id, "S");
        sourceAliases.push(a);
        labels.set(s.id, { type: "source", label: truncate(s.title ?? s.url ?? "Source", 100) });
        return `[${a}] ${s.title ?? s.url ?? "source"}${s.publishedAt ? ` (${s.publishedAt})` : ""}: ${truncate(s.snippet ?? s.contentExcerpt ?? "", 300)}`;
      });
      parts.push(`COMPANY RESEARCH SOURCES:\n${untrusted("sources", lines.join("\n"))}`);
    }
  }
  const fb = db
    .select()
    .from(schema.interviewFeedback)
    .where(jobId ? and(eq(schema.interviewFeedback.userId, userId), eq(schema.interviewFeedback.jobId, jobId)) : eq(schema.interviewFeedback.userId, userId))
    .orderBy(desc(schema.interviewFeedback.createdAt))
    .limit(8)
    .all();
  if (fb.length) {
    const lines = fb.map((f) => {
      const a = ids.alias(f.id, "FB");
      feedbackAliases.push(a);
      labels.set(f.id, { type: "feedback", label: `Feedback${f.round ? ` — ${f.round}` : ""}${f.date ? ` (${f.date})` : ""}` });
      return `[${a}] round: ${f.round ?? "?"}; outcome: ${f.outcome ?? "unknown"}; employer feedback (direct statements only): ${f.employerFeedback ?? "-"}; user reflection: ${f.userReflection ?? "-"}; lessons: ${f.lessons ?? "-"}`;
    });
    parts.push(`INTERVIEW FEEDBACK:\n${untrusted("interview_feedback", lines.join("\n"))}`);
  }
  const evidenceAliases = ctx.evidence.map((e) => ids.aliasOf(e.id)!).filter(Boolean);
  const storyAliases = ctx.stories.map((s) => ids.aliasOf(s.id)!).filter(Boolean);
  return { ids, facts, extra: parts.join("\n\n"), labels, fixture: { evidenceAliases, storyAliases, jobAlias, requirementAliases, feedbackAliases, sourceAliases } };
}

function validateOutput(d: ChatOutput, ids: IdMap): string[] {
  const errs: string[] = [];
  for (const c of d.citations) {
    const prefix = CITATION_PREFIX[c.type];
    if (!ids.has(c.alias, prefix) || !new RegExp(`^${prefix}\\d+$`).test(c.alias.trim())) errs.push(`unknown ${c.type} citation ${c.alias}`);
  }
  d.proposed_updates.forEach((p, i) => {
    if (p.type === "evidence_draft" && !p.payload.claim?.trim()) errs.push(`proposed_updates[${i}]: evidence_draft needs a claim`);
    if (p.type === "story_draft" && !p.payload.title?.trim()) errs.push(`proposed_updates[${i}]: story_draft needs a title`);
    if (p.type === "preference_note" && !p.payload.note?.trim()) errs.push(`proposed_updates[${i}]: preference_note needs a note`);
  });
  return errs;
}

/**
 * Send a user message and get a grounded answer. The user message is persisted first so it is never lost;
 * if the AI provider is unavailable the error propagates (424 provider_not_configured) and the UI shows the manual path.
 */
export async function sendMessage(userId: string, threadId: string, content: string) {
  const thread = getOwned(schema.chatThreads, threadId, userId, "Conversation");
  const text = content.trim();
  if (!text) throw badRequest("Write a message first.");
  const db = getDb();
  const history = messages(userId, threadId).slice(-12);
  const userMsgId = newId();
  db.insert(schema.chatMessages).values({ id: userMsgId, userId, threadId, role: "user", content: text, citations: [], proposedUpdates: [], createdAt: nowIso() }).run();
  const now = nowIso();
  db.update(schema.chatThreads)
    .set({ updatedAt: now, ...(thread.title === "New conversation" ? { title: truncate(text.replace(/\s+/g, " "), 80) } : {}) })
    .where(eq(schema.chatThreads.id, threadId))
    .run();

  const c = buildContext(userId, thread.jobId);
  const convo = history.map((m) => `${m.role.toUpperCase()}: ${truncate(m.content, 1500)}`).join("\n");
  const r = await runStructured(
    userId,
    {
      workflow: "career_chat",
      schemaName: "career_chat",
      system: system(
        "You are a careful career assistant. Answer the user's question using ONLY the approved career facts, the selected job data, interview feedback and sources provided. Cite every fact you rely on in `citations` using the exact aliases (EV = evidence, ST = story, J = job, R = requirement, FB = feedback, S = source). If the facts do not support an answer, say what is unknown. You cannot change the user's profile: if the user shares a new achievement, story or preference, you MAY propose it in `proposed_updates` (evidence_draft with a claim, story_draft with a title and STAR parts, or preference_note with a note). Proposals are drafts the user must review; never present them as saved. Leave payload fields that do not apply as null and skillNames as [].",
      ),
      prompt: `${c.facts}\n\n${c.extra}\n\nEARLIER CONVERSATION:\n${untrusted("conversation", convo || "(none)")}\n\nUSER QUESTION:\n${untrusted("user_message", text)}`,
      schema: ChatOut,
      fixtureInput: { question: text, ...c.fixture },
    },
    { promptVersion: PROMPT_VERSION, jobId: thread.jobId, inputRefs: { threadId }, validate: (d: ChatOutput) => validateOutput(d, c.ids) },
  );
  const seen = new Set<string>();
  const citations: { type: string; id: string; label: string }[] = [];
  for (const cit of r.data.citations) {
    const id = c.ids.resolve(cit.alias);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    citations.push({ type: cit.type, id, label: c.labels.get(id)?.label ?? cit.alias });
  }
  citations.push({ type: GENERATED_BY, id: r.model, label: r.promptVersion });
  const proposals = r.data.proposed_updates.map((p) => ({ id: newId(), type: p.type, payload: { ...p.payload } as Record<string, unknown>, status: "pending" as const }));
  const asstId = newId();
  db.insert(schema.chatMessages).values({ id: asstId, userId, threadId, role: "assistant", content: r.data.answer, citations, proposedUpdates: proposals, createdAt: nowIso() }).run();
  db.update(schema.chatThreads).set({ updatedAt: nowIso() }).where(eq(schema.chatThreads.id, threadId)).run();
  return getThread(userId, threadId);
}

const EditablePayload = z.object({
  claim: z.string().trim().max(2000).nullable().optional(),
  title: z.string().trim().max(300).nullable().optional(),
  situation: z.string().max(4000).nullable().optional(),
  task: z.string().max(4000).nullable().optional(),
  action: z.string().max(4000).nullable().optional(),
  result: z.string().max(4000).nullable().optional(),
  note: z.string().max(2000).nullable().optional(),
  skillNames: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
});
export const ProposalDecisionSchema = z.object({
  messageId: z.string().min(1),
  proposalId: z.string().min(1),
  decision: z.enum(["accept", "reject"]),
  payload: EditablePayload.optional(),
});

/**
 * Apply the user's explicit decision on a proposed update. Accepting creates a DRAFT record only
 * (evidence/story with status "draft", source "chat") — approved facts are never modified.
 */
export function decideProposal(userId: string, threadId: string, input: z.infer<typeof ProposalDecisionSchema>) {
  getOwned(schema.chatThreads, threadId, userId, "Conversation");
  const msg = getOwned(schema.chatMessages, input.messageId, userId, "Message");
  if (msg.threadId !== threadId) throw notFound("Message");
  const proposals = [...msg.proposedUpdates];
  const idx = proposals.findIndex((p) => p.id === input.proposalId);
  if (idx < 0) throw notFound("Proposed update");
  const p = proposals[idx];
  if (p.status !== "pending") throw new AppError("conflict", `This proposal was already ${p.status}.`, 409);
  const payload = { ...p.payload, ...(input.payload ?? {}) } as Record<string, any>;
  const db = getDb();
  const now = nowIso();
  let created: { type: string; id: string } | null = null;
  if (input.decision === "accept") {
    if (p.type === "evidence_draft") {
      const claim = String(payload.claim ?? "").trim();
      if (!claim) throw badRequest("The evidence draft needs a claim.");
      const id = newId();
      db.insert(schema.evidence)
        .values({ id, userId, parentType: "general", kind: "achievement", claim, skillNames: Array.isArray(payload.skillNames) ? payload.skillNames.map(String) : [], supportingNote: "Proposed in career chat — review, add details and approve in Career profile before it is used.", status: "draft", source: "chat", createdAt: now, updatedAt: now })
        .run();
      const row = db.select().from(schema.evidence).where(eq(schema.evidence.id, id)).get()!;
      recordEvidenceRevision(userId, row);
      created = { type: "evidence", id };
    } else if (p.type === "story_draft") {
      const title = String(payload.title ?? "").trim();
      if (!title) throw badRequest("The story draft needs a title.");
      const id = newId();
      db.insert(schema.stories)
        .values({ id, userId, title, situation: payload.situation ?? null, task: payload.task ?? null, action: payload.action ?? null, result: payload.result ?? null, tags: Array.isArray(payload.skillNames) ? payload.skillNames.map(String) : [], status: "draft", source: "chat", createdAt: now, updatedAt: now })
        .run();
      created = { type: "story", id };
    } else {
      if (!String(payload.note ?? "").trim()) throw badRequest("The note is empty.");
      created = null; // kept on the message as an accepted note; preferences are not changed automatically
    }
  }
  proposals[idx] = { ...p, payload: { ...payload, ...(created ? { createdType: created.type, createdId: created.id } : {}), decidedAt: now }, status: input.decision === "accept" ? "accepted" : "rejected" };
  db.update(schema.chatMessages).set({ proposedUpdates: proposals }).where(eq(schema.chatMessages.id, msg.id)).run();
  audit(userId, `career_chat.proposal_${input.decision}ed`, "chat_message", msg.id, { type: p.type, createdId: created?.id ?? null });
  return { created, proposal: proposals[idx] };
}

/** Accepted preference notes across all conversations (they are not applied to preferences automatically). */
export function acceptedNotes(userId: string) {
  return getDb()
    .select()
    .from(schema.chatMessages)
    .where(eq(schema.chatMessages.userId, userId))
    .all()
    .flatMap((m) => m.proposedUpdates.filter((p) => p.type === "preference_note" && p.status === "accepted").map((p) => ({ messageId: m.id, threadId: m.threadId, note: String(p.payload.note ?? ""), decidedAt: (p.payload.decidedAt as string) ?? m.createdAt })));
}
