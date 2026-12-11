import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { createTestUser, actAs, callRoute, db, schema } from "../helpers";
import { POST as genQuestions, GET as listQuestions } from "@/app/api/mining/questions/route";
import { POST as answer } from "@/app/api/mining/questions/[id]/answer/route";
import { POST as toEvidence } from "@/app/api/mining/questions/[id]/evidence/route";
import { GET as target } from "@/app/api/mining/target/route";
import { POST as createType } from "@/app/api/profile/[type]/route";
import { POST as createEvidence } from "@/app/api/evidence/route";
import { POST as review } from "@/app/api/profile/review/route";
import { POST as draftStory } from "@/app/api/stories/draft/route";
import { GET as listStories, POST as createStory } from "@/app/api/stories/route";
import { GET as getStory, PATCH as patchStory, DELETE as deleteStory } from "@/app/api/stories/[id]/route";
import { newId, nowIso } from "@/lib/util";

let A: ReturnType<typeof createTestUser>;
let B: ReturnType<typeof createTestUser>;
let requirementId: string;
let projectId: string;

beforeAll(() => {
  A = createTestUser("Mining A");
  B = createTestUser("Mining B");
  const now = nowIso();
  const jobId = newId();
  const jdId = newId();
  db().insert(schema.jobs).values({ id: jobId, userId: A.user.id, title: "Senior Product Manager", companyName: "Example Payments", createdAt: now, updatedAt: now }).run();
  db().insert(schema.jdVersions).values({ id: jdId, userId: A.user.id, jobId, version: 1, rawText: "Must have experience with API platforms.", contentHash: "h", createdAt: now }).run();
  requirementId = newId();
  db()
    .insert(schema.requirements)
    .values({ id: requirementId, userId: A.user.id, jobId, jdVersionId: jdId, term: "API platforms", normalizedTerm: "api platforms", category: "experience", mandatoryState: "mandatory", dedupKey: "api platforms", quote: "experience with API platforms", createdAt: now, updatedAt: now })
    .run();
});
afterEach(() => {
  process.env.CAREEROS_FIXTURE_AI = "1";
});

describe("FR-03 experience mining", () => {
  it("loads requirement + job context for /profile/mining?requirementId=", async () => {
    actAs(A.token);
    const r = await callRoute(target as any, { url: `/api/mining/target?targetType=requirement&targetId=${requirementId}` });
    expect(r.status).toBe(200);
    expect(r.data.target.label).toBe("Requirement: API platforms");
    expect(r.data.target.job.title).toBe("Senior Product Manager");
  });

  it("generates focused questions and never repeats answered ones", async () => {
    actAs(A.token);
    const r = await callRoute(genQuestions as any, { body: { targetType: "requirement", targetId: requirementId } });
    expect(r.status).toBe(200);
    expect(r.data.created).toBe(6);
    const focuses = r.data.questions.map((q: any) => q.focus).sort();
    expect(focuses).toEqual(["baseline", "challenge", "outcome", "ownership", "scope", "skill"]);
    const own = r.data.questions.find((q: any) => q.focus === "ownership");
    const base = r.data.questions.find((q: any) => q.focus === "baseline");
    await callRoute(answer as any, { params: { id: own.id }, body: { state: "answered", answer: "I owned the partner API roadmap and wrote the specs." } });
    await callRoute(answer as any, { params: { id: base.id }, body: { state: "not_measured" } });
    // Asking again creates nothing new: the AI returns the same topics and code dedupes.
    const again = await callRoute(genQuestions as any, { body: { targetType: "requirement", targetId: requirementId } });
    expect(again.data.created).toBe(0);
    expect(again.data.skippedDuplicates).toBe(6);
    expect(again.data.questions.length).toBe(6);
    const listed = await callRoute(listQuestions as any, { url: `/api/mining/questions?targetType=requirement&targetId=${requirementId}` });
    expect(listed.data.questions.filter((q: any) => q.focus === "ownership").length).toBe(1);
    const b = listed.data.questions.find((q: any) => q.id === base.id);
    expect(b.answerState).toBe("not_measured");
    expect(b.gapType).toBe("missing_documentation");
  });

  it("strips invented numbers and launch claims from phrasing, classifies gaps, and creates DRAFT evidence", async () => {
    actAs(A.token);
    const p = await callRoute(createType as any, { params: { type: "projects" }, body: { name: "D2i", projectStatus: "development" } });
    projectId = p.data.item.id;
    const g = await callRoute(genQuestions as any, { body: { targetType: "project", targetId: projectId } });
    expect(g.data.created).toBe(5);
    const outcome = g.data.questions.find((q: any) => q.focus === "outcome");
    const a = await callRoute(answer as any, { params: { id: outcome.id }, body: { state: "answered", answer: "We cut manual data entry for 3 partner teams by automating the intake form." } });
    expect(a.status).toBe(200);
    expect(a.data.ai).toBe("succeeded");
    const s: string = a.data.question.suggestedPhrasing;
    expect(s).toBeTruthy();
    expect(s).not.toMatch(/40%/);
    expect(s).not.toMatch(/10,000/);
    expect(s).not.toMatch(/launched/i);
    expect(a.data.flags.join(" ")).toMatch(/40%/);
    expect(a.data.flags.join(" ")).toMatch(/launch/i);
    expect(a.data.metric).toBeNull();
    expect(a.data.contribution).toBe("team");
    expect(a.data.question.gapType).toBe("missing_documentation");
    // Missing skill vs missing documentation.
    const sc = g.data.questions.find((q: any) => q.focus === "scope");
    const ms = await callRoute(answer as any, { params: { id: sc.id }, body: { state: "answered", answer: "I have never worked on the scope definition for this." } });
    expect(ms.data.question.gapType).toBe("missing_skill");
    expect(ms.data.question.suggestedPhrasing).toBeNull();
    // Validation: answered requires text.
    expect((await callRoute(answer as any, { params: { id: sc.id }, body: { state: "answered", answer: "" } })).status).toBe(400);
    // Create draft evidence from the suggestion, under the project by default.
    const ev = await callRoute(toEvidence as any, { params: { id: outcome.id }, body: { claim: "Automated the intake form, cutting manual data entry for 3 partner teams", contribution: "team" } });
    expect(ev.status).toBe(200);
    expect(ev.data.evidence.status).toBe("draft");
    expect(ev.data.evidence.source).toBe("mining");
    expect(ev.data.evidence.parentType).toBe("project");
    expect(ev.data.evidence.parentId).toBe(projectId);
    expect(ev.data.question.draftEvidenceId).toBe(ev.data.evidence.id);
    const marker = await callRoute(toEvidence as any, { params: { id: outcome.id }, body: { claim: "Improved by [number removed — unsupported]" } });
    expect(marker.status).toBe(400);
    // Explicit approval is a separate step.
    const ap = await callRoute(review as any, { body: { action: "approve", items: [{ type: "evidence", id: ev.data.evidence.id }] } });
    expect(ap.data.succeeded).toBe(1);
  });

  it("works without AI: answers are saved and the user writes evidence manually", async () => {
    actAs(A.token);
    const listed = await callRoute(listQuestions as any, { url: `/api/mining/questions?targetType=project&targetId=${projectId}` });
    const ch = listed.data.questions.find((q: any) => q.focus === "challenge");
    process.env.CAREEROS_FIXTURE_AI = "0";
    const a = await callRoute(answer as any, { params: { id: ch.id }, body: { state: "answered", answer: "Legacy data had no consistent IDs; I designed a matching approach." } });
    expect(a.status).toBe(200);
    expect(a.data.ai).toBe("not_configured");
    expect(a.data.question.answerState).toBe("answered");
    const gen = await callRoute(genQuestions as any, { body: { targetType: "project", targetId: projectId } });
    expect(gen.status).toBe(424);
    expect(gen.data.error.code).toBe("provider_not_configured");
  });

  it("other users cannot use someone else's targets or questions", async () => {
    actAs(A.token);
    const listed = await callRoute(listQuestions as any, { url: "/api/mining/questions" });
    const qid = listed.data.questions[0].id;
    actAs(B.token);
    expect((await callRoute(genQuestions as any, { body: { targetType: "requirement", targetId: requirementId } })).status).toBe(404);
    expect((await callRoute(target as any, { url: `/api/mining/target?targetType=project&targetId=${projectId}` })).status).toBe(404);
    expect((await callRoute(answer as any, { params: { id: qid }, body: { state: "unknown" } })).status).toBe(404);
    expect((await callRoute(toEvidence as any, { params: { id: qid }, body: { claim: "x" } })).status).toBe(404);
    expect((await callRoute(listQuestions as any, { url: "/api/mining/questions" })).data.questions.length).toBe(0);
  });
});

describe("FR-04 story bank", () => {
  let noResultId: string;
  let withResultId: string;
  beforeAll(async () => {
    actAs(A.token);
    const e1 = await callRoute(createEvidence as any, { body: { claim: "Facilitated discovery workshops with branch operations staff", contribution: "individual" } });
    const e2 = await callRoute(createEvidence as any, { body: { claim: "Reduced loan approval time", metricName: "approval time", metricValue: "18", metricUnit: "%", timeframe: "6 months", contribution: "team" } });
    noResultId = e1.data.item.id;
    withResultId = e2.data.item.id;
  });

  it("only approved evidence can be used for AI drafts", async () => {
    actAs(A.token);
    const r = await callRoute(draftStory as any, { body: { evidenceIds: [noResultId] } });
    expect(r.status).toBe(400);
    await callRoute(review as any, { body: { action: "approve", items: [{ type: "evidence", id: noResultId }, { type: "evidence", id: withResultId }] } });
  });

  it("never invents a result when the evidence has none", async () => {
    actAs(A.token);
    const r = await callRoute(draftStory as any, { body: { evidenceIds: [noResultId] } });
    expect(r.status).toBe(200);
    expect(r.data.story.result).toBeNull();
    expect(r.data.story.status).toBe("draft");
    expect(r.data.story.evidenceIds).toEqual([noResultId]);
    expect(r.data.hasResult).toBe(false);
    expect(r.data.isFixture).toBe(true);
    expect(JSON.stringify(r.data.story)).not.toMatch(/25%/);
  });

  it("keeps recorded results but strips numbers not in the evidence", async () => {
    actAs(A.token);
    const r = await callRoute(draftStory as any, { body: { evidenceIds: [withResultId] } });
    expect(r.data.story.result).toMatch(/18%/);
    expect(r.data.story.result).not.toMatch(/25%/);
    expect(r.data.flags.join(" ")).toMatch(/25%/);
  });

  it("supports manual STAR CRUD with tags, questions, evidence refs and approval", async () => {
    actAs(A.token);
    const c = await callRoute(createStory as any, { body: { title: "Workshops", situation: "S", task: "T", action: "A", result: null, evidenceIds: [noResultId], tags: ["discovery"], potentialQuestions: ["Tell me about stakeholder alignment"] } });
    expect(c.status).toBe(200);
    expect(c.data.item.status).toBe("draft");
    const bad = await callRoute(createStory as any, { body: { title: "x", evidenceIds: ["missing"] } });
    expect(bad.status).toBe(400);
    const p = await callRoute(patchStory as any, { method: "PATCH", params: { id: c.data.item.id }, body: { action: "Ran four workshops" } });
    expect(p.data.item.action).toBe("Ran four workshops");
    const ap = await callRoute(review as any, { body: { action: "approve", items: [{ type: "stories", id: c.data.item.id }] } });
    expect(ap.data.succeeded).toBe(1);
    const list = await callRoute(listStories as any, { url: "/api/stories" });
    expect(list.data.items.length).toBeGreaterThanOrEqual(3);
    actAs(B.token);
    expect((await callRoute(getStory as any, { params: { id: c.data.item.id } })).status).toBe(404);
    expect((await callRoute(draftStory as any, { body: { evidenceIds: [noResultId] } })).status).toBe(400);
    actAs(A.token);
    expect((await callRoute(deleteStory as any, { method: "DELETE", params: { id: c.data.item.id } })).status).toBe(200);
    const gone = db().select().from(schema.stories).where(eq(schema.stories.id, c.data.item.id)).get();
    expect(gone).toBeUndefined();
  });
});
