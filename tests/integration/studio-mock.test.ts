import { describe, it, expect, beforeAll } from "vitest";
import { and, eq } from "drizzle-orm";
import { createTestUser, actAs, callRoute, db, schema } from "../helpers";
import { seedJob } from "./studio-seed";
import { newId, nowIso } from "@/lib/util";
import { GET as listRoute, POST as startRoute } from "@/app/api/mock-interviews/route";
import { GET as getRoute } from "@/app/api/mock-interviews/[id]/route";
import { POST as nextRoute } from "@/app/api/mock-interviews/[id]/next/route";
import { POST as pauseRoute } from "@/app/api/mock-interviews/[id]/pause/route";
import { POST as resumeRoute } from "@/app/api/mock-interviews/[id]/resume/route";
import { POST as endRoute } from "@/app/api/mock-interviews/[id]/end/route";
import { POST as transferRoute } from "@/app/api/mock-interviews/[id]/transfer/route";
import { POST as answerRoute } from "@/app/api/mock-interviews/[id]/turns/[turnId]/answer/route";
import { POST as evaluateRoute } from "@/app/api/mock-interviews/[id]/turns/[turnId]/evaluate/route";
import { POST as followupRoute } from "@/app/api/mock-interviews/[id]/turns/[turnId]/followup/route";
import { POST as retryRoute } from "@/app/api/mock-interviews/[id]/turns/[turnId]/retry/route";
import { POST as selfReviewRoute } from "@/app/api/mock-interviews/[id]/turns/[turnId]/self-review/route";

let owner: ReturnType<typeof createTestUser>;
let other: ReturnType<typeof createTestUser>;
let jobId: string;
let planId: string;
const LONG = "In my last role I owned onboarding. I interviewed users, found the drop-off step, proposed two options, and we chose the simpler one because of time constraints. I measured completion weekly and shared results with the team, then iterated twice based on what we learned from support tickets and session data.";

beforeAll(() => {
  owner = createTestUser("Owner");
  other = createTestUser("Other");
  jobId = seedJob(owner.user.id);
  planId = newId();
  db().insert(schema.interviewPlans).values({ id: planId, userId: owner.user.id, jobId, version: 1, status: "succeeded", createdAt: nowIso(), updatedAt: nowIso() }).run();
});

describe("mock interviews (FR-22)", () => {
  let sessionId: string;

  it("full flow: start → answer → evaluate → follow-up → pause → resume → end → transfer", async () => {
    actAs(owner.token);
    const s = await callRoute(startRoute as any, { body: { role: "Product Manager", round: "product_sense", difficulty: "medium", totalQuestions: 2, jobId, companyFocus: true } });
    expect(s.status).toBe(200);
    sessionId = s.data.session.id;
    expect(s.data.current).toBeNull();

    const q1 = await callRoute(nextRoute as any, { params: { id: sessionId } });
    expect(q1.status).toBe(200);
    const t1 = q1.data.current;
    expect(t1.idx).toBe(0);
    // cannot skip ahead without answering
    expect((await callRoute(nextRoute as any, { params: { id: sessionId } })).status).toBe(409);

    const a1 = await callRoute(answerRoute as any, { params: { id: sessionId, turnId: t1.id }, body: { answer: LONG } });
    expect(a1.status).toBe(200);
    expect(a1.data.evaluationError).toBeNull();
    const ev1 = a1.data.turns.find((t: any) => t.id === t1.id);
    expect(ev1.evaluationStatus).toBe("evaluated");
    expect(ev1.rubric.map((r: any) => r.dimension)).toEqual(["relevance", "structure", "reasoning", "clarity", "evidence", "product_thinking"]);
    for (const r of ev1.rubric) {
      expect(r.score).toBeGreaterThanOrEqual(1);
      expect(r.score).toBeLessThanOrEqual(5);
      expect(r.reason).toBeTruthy();
      expect(r.improvement).toBeTruthy();
    }
    expect(ev1.followupQuestion).toBeTruthy();
    const fu = await callRoute(followupRoute as any, { params: { id: sessionId, turnId: t1.id }, body: { answer: "I would validate earlier with a prototype." } });
    expect(fu.data.turns.find((t: any) => t.id === t1.id).followupAnswer).toContain("prototype");

    // pause → actions blocked → resume continues at currentIndex
    const p = await callRoute(pauseRoute as any, { params: { id: sessionId } });
    expect(p.data.session.status).toBe("paused");
    expect((await callRoute(nextRoute as any, { params: { id: sessionId } })).status).toBe(409);
    const list = await callRoute(listRoute as any);
    expect(list.data.sessions.find((x: any) => x.id === sessionId)).toMatchObject({ status: "paused", answeredCount: 1 });
    const r = await callRoute(resumeRoute as any, { params: { id: sessionId } });
    expect(r.data.session.status).toBe("active");
    expect(r.data.current.id).toBe(t1.id);

    const q2 = await callRoute(nextRoute as any, { params: { id: sessionId } });
    const t2 = q2.data.current;
    expect(t2.idx).toBe(1);
    expect(t2.question).not.toBe(t1.question); // no repeats
    await callRoute(answerRoute as any, { params: { id: sessionId, turnId: t2.id }, body: { answer: "Short answer." } });

    // retry question 2: new attempt, old kept
    const rt = await callRoute(retryRoute as any, { params: { id: sessionId, turnId: t2.id } });
    expect(rt.data.current.attempt).toBe(2);
    expect(rt.data.current.question).toBe(t2.question);
    expect(rt.data.turns.filter((t: any) => t.idx === 1)).toHaveLength(2);
    await callRoute(answerRoute as any, { params: { id: sessionId, turnId: rt.data.current.id }, body: { answer: LONG } });
    expect((await callRoute(nextRoute as any, { params: { id: sessionId } })).status).toBe(409); // all asked

    const end = await callRoute(endRoute as any, { params: { id: sessionId } });
    expect(end.status).toBe(200);
    const sum = end.data.session.summary;
    expect(end.data.session.status).toBe("completed");
    expect(sum.answeredCount).toBe(2);
    expect(sum.evaluatedCount).toBe(2);
    expect(sum.averages.overall).toBeGreaterThan(0);
    expect(sum.averages.dimensions.relevance.count).toBe(2); // latest attempts only
    expect(sum.improvements.length).toBeGreaterThan(0);
    expect(sum.source).toBe("ai");

    const tr = await callRoute(transferRoute as any, { params: { id: sessionId }, body: { items: sum.improvements.slice(0, 2).map((i: any) => ({ title: i.text })) } });
    expect(tr.status).toBe(200);
    expect(tr.data.tasks).toHaveLength(2);
    for (const t of tr.data.tasks) expect(t).toMatchObject({ origin: "mock", jobId, planId, category: "practice" });
    const dup = await callRoute(transferRoute as any, { params: { id: sessionId }, body: { items: [{ title: sum.improvements[0].text }] } });
    expect(dup.data.skipped).toBe(1);
    const rows = db().select().from(schema.prepTasks).where(and(eq(schema.prepTasks.userId, owner.user.id), eq(schema.prepTasks.origin, "mock"))).all();
    expect(rows).toHaveLength(2);
  });

  it("provider failure during evaluation preserves the answer; retry evaluates it", async () => {
    actAs(owner.token);
    const s = await callRoute(startRoute as any, { body: { role: "PM", round: "behavioural", difficulty: "easy", totalQuestions: 1 } });
    const id = s.data.session.id;
    const q = await callRoute(nextRoute as any, { params: { id } });
    const turnId = q.data.current.id;
    const prev = process.env.CAREEROS_FIXTURE_AI;
    process.env.CAREEROS_FIXTURE_AI = "0";
    let a;
    try {
      a = await callRoute(answerRoute as any, { params: { id, turnId }, body: { answer: LONG } });
    } finally {
      process.env.CAREEROS_FIXTURE_AI = prev;
    }
    expect(a.status).toBe(200);
    expect(a.data.evaluationError.code).toBe("provider_not_configured");
    const saved = db().select().from(schema.mockTurns).where(eq(schema.mockTurns.id, turnId)).get()!;
    expect(saved.answer).toBe(LONG);
    expect(saved.evaluationStatus).toBe("failed");
    const retry = await callRoute(evaluateRoute as any, { params: { id, turnId } });
    expect(retry.data.evaluationError).toBeNull();
    expect(retry.data.current.evaluationStatus).toBe("evaluated");
    expect(retry.data.current.answer).toBe(LONG);
  });

  it("manual path: own question + self-review rubric without AI; deterministic summary", async () => {
    actAs(owner.token);
    const prev = process.env.CAREEROS_FIXTURE_AI;
    process.env.CAREEROS_FIXTURE_AI = "0";
    try {
      const s = await callRoute(startRoute as any, { body: { role: "PM", round: "execution", difficulty: "hard", totalQuestions: 1 } });
      const id = s.data.session.id;
      expect((await callRoute(nextRoute as any, { params: { id } })).status).toBe(424);
      const q = await callRoute(nextRoute as any, { params: { id }, body: { question: "How would you cut scope for a late launch?" } });
      expect(q.data.current.question).toBe("How would you cut scope for a late launch?");
      const turnId = q.data.current.id;
      await callRoute(answerRoute as any, { params: { id, turnId }, body: { answer: "I would rank by impact.", evaluate: false } });
      const dims = ["relevance", "structure", "reasoning", "clarity", "evidence", "product_thinking"];
      const bad = await callRoute(selfReviewRoute as any, { params: { id, turnId }, body: { rubric: dims.slice(1).map((d) => ({ dimension: d, score: 3, reason: "r", improvement: "i" })) } });
      expect(bad.status).toBe(400);
      const sr = await callRoute(selfReviewRoute as any, { params: { id, turnId }, body: { rubric: dims.map((d, i) => ({ dimension: d, score: (i % 5) + 1, reason: "my reason", improvement: `improve ${d}` })) } });
      expect(sr.data.current.evaluationStatus).toBe("self_reviewed");
      const end = await callRoute(endRoute as any, { params: { id } });
      expect(end.data.session.summary.source).toBe("deterministic");
      expect(end.data.session.summary.selfReviewedCount).toBe(1);
      expect(end.data.session.summary.improvements[0]).toEqual({ dimension: "relevance", text: "improve relevance" });
    } finally {
      process.env.CAREEROS_FIXTURE_AI = prev;
    }
  });

  it("validation and cross-user 404", async () => {
    actAs(owner.token);
    expect((await callRoute(startRoute as any, { body: { role: "", round: "x", difficulty: "medium", totalQuestions: 3 } })).status).toBe(400);
    expect((await callRoute(startRoute as any, { body: { role: "PM", round: "x", difficulty: "extreme", totalQuestions: 3 } })).status).toBe(400);
    actAs(other.token);
    expect((await callRoute(getRoute as any, { params: { id: sessionId } })).status).toBe(404);
    expect((await callRoute(pauseRoute as any, { params: { id: sessionId } })).status).toBe(404);
    expect((await callRoute(transferRoute as any, { params: { id: sessionId }, body: { items: [{ title: "x" }] } })).status).toBe(404);
    expect((await callRoute(startRoute as any, { body: { role: "PM", round: "x", difficulty: "medium", totalQuestions: 3, jobId } })).status).toBe(404);
    expect((await callRoute(listRoute as any)).data.sessions).toEqual([]);
  });
});
