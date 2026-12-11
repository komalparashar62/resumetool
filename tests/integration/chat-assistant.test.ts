import { describe, it, expect, beforeAll } from "vitest";
import { createTestUser, actAs, callRoute, db, schema } from "../helpers";
import { and, eq } from "drizzle-orm";
import { newId, nowIso } from "@/lib/util";
import * as threadsRoute from "@/app/api/career-chat/route";
import * as threadRoute from "@/app/api/career-chat/[id]/route";
import * as messagesRoute from "@/app/api/career-chat/[id]/messages/route";
import * as proposalsRoute from "@/app/api/career-chat/[id]/proposals/route";
import * as notesRoute from "@/app/api/career-chat/notes/route";

describe("career chat (FR-29)", () => {
  const a = createTestUser("Alice");
  const b = createTestUser("Bob");
  let jobId: string;
  let approvedId: string;
  beforeAll(() => {
    const now = nowIso();
    approvedId = newId();
    db().insert(schema.evidence).values({ id: approvedId, userId: a.user.id, claim: "Reduced report latency by 40%", status: "approved", createdAt: now, updatedAt: now }).run();
    db().insert(schema.evidence).values({ id: newId(), userId: a.user.id, claim: "DRAFT ONLY claim", status: "draft", createdAt: now, updatedAt: now }).run();
    jobId = newId();
    const jdv = newId();
    db().insert(schema.jobs).values({ id: jobId, userId: a.user.id, title: "Data Engineer", companyName: "Acme", createdAt: now, updatedAt: now }).run();
    db().insert(schema.jdVersions).values({ id: jdv, userId: a.user.id, jobId, version: 1, rawText: "jd", contentHash: "h", createdAt: now }).run();
    db().update(schema.jobs).set({ currentJdVersionId: jdv }).where(eq(schema.jobs.id, jobId)).run();
    db().insert(schema.requirements).values({ id: newId(), userId: a.user.id, jobId, jdVersionId: jdv, term: "Spark", normalizedTerm: "spark", category: "tool", mandatoryState: "mandatory", dedupKey: "spark", createdAt: now, updatedAt: now }).run();
    db().insert(schema.interviewFeedback).values({ id: newId(), userId: a.user.id, jobId, round: "Screen", employerFeedback: "Strong SQL", createdAt: now, updatedAt: now }).run();
    actAs(a.token);
  });

  it("answers with citations scoped to approved facts, the selected job and feedback; persists messages", async () => {
    const t = await callRoute(threadsRoute.POST as any, { body: { jobId } });
    expect(t.status).toBe(200);
    const r = await callRoute(messagesRoute.POST as any, { params: { id: t.data.thread.id }, body: { content: "How do I position myself for this role?" } });
    expect(r.status).toBe(200);
    const [user, asst] = r.data.messages;
    expect(user.role).toBe("user");
    expect(asst.role).toBe("assistant");
    expect(asst.isFixture).toBe(true);
    expect(asst.promptVersion).toBe("career_chat@1");
    const types = asst.citations.map((c: any) => c.type);
    expect(types).toEqual(expect.arrayContaining(["evidence", "job", "requirement", "feedback"]));
    const ev = asst.citations.find((c: any) => c.type === "evidence");
    expect(ev.id).toBe(approvedId); // drafts are never in context
    expect(ev.label).toContain("Reduced report latency");
    expect(r.data.thread.title).toContain("position myself");
    const reload = await callRoute(threadRoute.GET as any, { params: { id: t.data.thread.id } });
    expect(reload.data.messages).toHaveLength(2);
  });

  it("proposed updates need explicit consent and create drafts only; approved facts are unchanged", async () => {
    const t = await callRoute(threadsRoute.POST as any, { body: {} });
    const tid = t.data.thread.id;
    const r = await callRoute(messagesRoute.POST as any, { params: { id: tid }, body: { content: "I led the migration of our warehouse to BigQuery. I prefer remote roles." } });
    const asst = r.data.messages.at(-1);
    const evp = asst.proposedUpdates.find((p: any) => p.type === "evidence_draft");
    const note = asst.proposedUpdates.find((p: any) => p.type === "preference_note");
    expect(evp.status).toBe("pending");
    const before = db().select().from(schema.evidence).where(eq(schema.evidence.userId, a.user.id)).all();
    expect(before).toHaveLength(2); // nothing created without consent
    const approvedBefore = before.find((e) => e.id === approvedId)!;

    const acc = await callRoute(proposalsRoute.POST as any, { params: { id: tid }, body: { messageId: asst.id, proposalId: evp.id, decision: "accept", payload: { claim: "Led the warehouse migration to BigQuery" } } });
    expect(acc.status).toBe(200);
    expect(acc.data.created.type).toBe("evidence");
    const created = db().select().from(schema.evidence).where(eq(schema.evidence.id, acc.data.created.id)).get()!;
    expect(created).toMatchObject({ status: "draft", source: "chat", claim: "Led the warehouse migration to BigQuery" });
    const approvedAfter = db().select().from(schema.evidence).where(eq(schema.evidence.id, approvedId)).get()!;
    expect(approvedAfter).toEqual(approvedBefore);
    expect((await callRoute(proposalsRoute.POST as any, { params: { id: tid }, body: { messageId: asst.id, proposalId: evp.id, decision: "accept" } })).status).toBe(409);

    const noteAcc = await callRoute(proposalsRoute.POST as any, { params: { id: tid }, body: { messageId: asst.id, proposalId: note.id, decision: "accept" } });
    expect(noteAcc.data.created).toBeNull();
    const prefs = db().select().from(schema.preferences).where(eq(schema.preferences.userId, a.user.id)).get()!;
    expect(prefs.workModel).toBeNull(); // preferences are not changed automatically
    expect((await callRoute(notesRoute.GET as any)).data.notes[0].note).toContain("prefer remote");

    // Reject path creates nothing
    const r2 = await callRoute(messagesRoute.POST as any, { params: { id: tid }, body: { content: "We shipped a new pricing page." } });
    const p2 = r2.data.messages.at(-1).proposedUpdates[0];
    const count = db().select().from(schema.evidence).where(eq(schema.evidence.userId, a.user.id)).all().length;
    await callRoute(proposalsRoute.POST as any, { params: { id: tid }, body: { messageId: r2.data.messages.at(-1).id, proposalId: p2.id, decision: "reject" } });
    expect(db().select().from(schema.evidence).where(eq(schema.evidence.userId, a.user.id)).all().length).toBe(count);
  });

  it("provider not configured: user message is kept and a 424 is returned", async () => {
    const t = await callRoute(threadsRoute.POST as any, { body: {} });
    process.env.CAREEROS_FIXTURE_AI = "0";
    try {
      const r = await callRoute(messagesRoute.POST as any, { params: { id: t.data.thread.id }, body: { content: "Hello?" } });
      expect(r.status).toBe(424);
      expect(r.data.error.code).toBe("provider_not_configured");
    } finally {
      process.env.CAREEROS_FIXTURE_AI = "1";
    }
    const msgs = db().select().from(schema.chatMessages).where(and(eq(schema.chatMessages.threadId, t.data.thread.id))).all();
    expect(msgs.map((m) => m.role)).toEqual(["user"]);
  });

  it("other users get 404 on threads, messages and proposals; cannot attach foreign jobs", async () => {
    const t = await callRoute(threadsRoute.POST as any, { body: { jobId } });
    actAs(b.token);
    expect((await callRoute(threadRoute.GET as any, { params: { id: t.data.thread.id } })).status).toBe(404);
    expect((await callRoute(messagesRoute.POST as any, { params: { id: t.data.thread.id }, body: { content: "hi" } })).status).toBe(404);
    expect((await callRoute(proposalsRoute.POST as any, { params: { id: t.data.thread.id }, body: { messageId: "x", proposalId: "y", decision: "accept" } })).status).toBe(404);
    expect((await callRoute(threadsRoute.POST as any, { body: { jobId } })).status).toBe(404);
    expect((await callRoute(threadsRoute.GET as any)).data.threads).toHaveLength(0);
    actAs(a.token);
  });
});
