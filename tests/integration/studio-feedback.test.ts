import { describe, it, expect, beforeAll } from "vitest";
import { eq } from "drizzle-orm";
import { createTestUser, actAs, callRoute, db, schema } from "../helpers";
import { seedJob } from "./studio-seed";
import { newId, nowIso } from "@/lib/util";
import { GET as listRoute, POST as createRoute } from "@/app/api/feedback/route";
import { GET as getRoute, PATCH as patchRoute, DELETE as deleteRoute } from "@/app/api/feedback/[id]/route";
import { POST as suggestRoute } from "@/app/api/feedback/[id]/suggest/route";
import { POST as promoteRoute } from "@/app/api/feedback/[id]/promote/route";
import { POST as dismissRoute } from "@/app/api/feedback/[id]/dismiss/route";

let owner: ReturnType<typeof createTestUser>;
let other: ReturnType<typeof createTestUser>;
let jobId: string;
let otherJob: string;
let planId: string;

beforeAll(() => {
  owner = createTestUser("Owner");
  other = createTestUser("Other");
  jobId = seedJob(owner.user.id);
  otherJob = seedJob(owner.user.id, { title: "Designer", companyName: "Initech" });
  planId = newId();
  db().insert(schema.interviewPlans).values({ id: planId, userId: owner.user.id, jobId, version: 1, status: "succeeded", createdAt: nowIso(), updatedAt: nowIso() }).run();
});

const counts = (userId: string) => ({
  evidence: db().select().from(schema.evidence).where(eq(schema.evidence.userId, userId)).all().length,
  stories: db().select().from(schema.stories).where(eq(schema.stories.userId, userId)).all().length,
  tasks: db().select().from(schema.prepTasks).where(eq(schema.prepTasks.userId, userId)).all().length,
});

describe("interview feedback (FR-23)", () => {
  let fbId: string;

  it("records feedback with employer statements and reflection kept separate", async () => {
    actAs(owner.token);
    const r = await callRoute(createRoute as any, {
      body: {
        jobId,
        round: "Hiring manager",
        date: "2026-12-01",
        questions: [{ question: "Tell me about a hard trade-off", answer: "I cut scope on onboarding" }, { question: "", answer: null }],
        employerFeedback: "Strong structure; wanted more metrics.",
        userReflection: "I rushed the metrics part.",
        outcome: "passed",
        lessons: "metric definitions",
      },
    });
    expect(r.status).toBe(200);
    fbId = r.data.feedback.id;
    expect(r.data.feedback.questions).toHaveLength(1);
    expect(r.data.feedback.employerFeedback).toBe("Strong structure; wanted more metrics.");
    expect(r.data.feedback.userReflection).toBe("I rushed the metrics part.");
    await callRoute(createRoute as any, { body: { jobId: otherJob, round: "Screen" } });
    const filtered = await callRoute(listRoute as any, { url: `/api/feedback?jobId=${jobId}` });
    expect(filtered.data.feedback.map((f: any) => f.id)).toEqual([fbId]);
    expect((await callRoute(createRoute as any, { body: { outcome: "great" } })).status).toBe(400);
  });

  it("suggestions create nothing until requested; then create DRAFT rows and a prep task", async () => {
    actAs(owner.token);
    const before = counts(owner.user.id);
    const s = await callRoute(suggestRoute as any, { params: { id: fbId } });
    expect(s.status).toBe(200);
    const sugg = s.data.feedback.suggestions;
    expect(sugg.map((x: any) => x.kind).sort()).toEqual(["evidence", "prep_gap", "story"]);
    expect(sugg.every((x: any) => x.status === "suggested")).toBe(true);
    expect(counts(owner.user.id)).toEqual(before);

    const evIdx = sugg.findIndex((x: any) => x.kind === "evidence");
    const pe = await callRoute(promoteRoute as any, { params: { id: fbId }, body: { kind: "evidence", suggestionIndex: evIdx } });
    expect(pe.data.created.type).toBe("evidence");
    const ev = db().select().from(schema.evidence).where(eq(schema.evidence.id, pe.data.created.id)).get()!;
    expect(ev.status).toBe("draft");
    expect(ev.source).toBe("feedback");
    expect(pe.data.feedback.suggestions[evIdx].status).toBe("created");

    const stIdx = sugg.findIndex((x: any) => x.kind === "story");
    const ps = await callRoute(promoteRoute as any, { params: { id: fbId }, body: { kind: "story", suggestionIndex: stIdx } });
    expect(db().select().from(schema.stories).where(eq(schema.stories.id, ps.data.created.id)).get()!.status).toBe("draft");

    const pt = await callRoute(promoteRoute as any, { params: { id: fbId }, body: { kind: "prep_gap", text: "Practise defining success metrics" } });
    const task = db().select().from(schema.prepTasks).where(eq(schema.prepTasks.id, pt.data.created.id)).get()!;
    expect(task).toMatchObject({ origin: "feedback", jobId, planId, title: "Practise defining success metrics" });

    const pgIdx = sugg.findIndex((x: any) => x.kind === "prep_gap");
    const d = await callRoute(dismissRoute as any, { params: { id: fbId }, body: { suggestionIndex: pgIdx } });
    expect(d.data.feedback.suggestions[pgIdx].status).toBe("dismissed");
    // regenerating keeps created/dismissed items
    const again = await callRoute(suggestRoute as any, { params: { id: fbId } });
    expect(again.data.feedback.suggestions.filter((x: any) => x.status !== "suggested")).toHaveLength(3);
    expect(counts(owner.user.id)).toEqual({ evidence: before.evidence + 1, stories: before.stories + 1, tasks: before.tasks + 1 });
  });

  it("can be corrected and deleted without touching other records", async () => {
    actAs(owner.token);
    const p = await callRoute(patchRoute as any, { method: "PATCH", params: { id: fbId }, body: { outcome: "rejected", userReflection: "Corrected reflection" } });
    expect(p.data.feedback.outcome).toBe("rejected");
    expect(p.data.feedback.employerFeedback).toBe("Strong structure; wanted more metrics.");
    const before = counts(owner.user.id);
    const del = await callRoute(deleteRoute as any, { method: "DELETE", params: { id: fbId } });
    expect(del.status).toBe(200);
    expect((await callRoute(getRoute as any, { params: { id: fbId } })).status).toBe(404);
    expect(counts(owner.user.id)).toEqual(before); // drafts already created stay (user deletes them in the profile)
  });

  it("is invisible to other users", async () => {
    actAs(owner.token);
    const c = await callRoute(createRoute as any, { body: { round: "Panel" } });
    actAs(other.token);
    expect((await callRoute(getRoute as any, { params: { id: c.data.feedback.id } })).status).toBe(404);
    expect((await callRoute(deleteRoute as any, { method: "DELETE", params: { id: c.data.feedback.id } })).status).toBe(404);
    expect((await callRoute(suggestRoute as any, { params: { id: c.data.feedback.id } })).status).toBe(404);
    expect((await callRoute(promoteRoute as any, { params: { id: c.data.feedback.id }, body: { kind: "evidence", text: "x" } })).status).toBe(404);
    expect((await callRoute(createRoute as any, { body: { jobId } })).status).toBe(404);
    expect((await callRoute(listRoute as any)).data.feedback).toEqual([]);
  });
});
