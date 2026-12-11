import { describe, it, expect, beforeAll } from "vitest";
import { createTestUser, actAs, callRoute, db, schema } from "../helpers";
import { eq } from "drizzle-orm";
import { newId, nowIso } from "@/lib/util";
import * as gapsRoute from "@/app/api/learning/gaps/route";
import * as planRoute from "@/app/api/learning/plan/route";
import * as learningRoute from "@/app/api/learning/route";
import * as tasksRoute from "@/app/api/learning/tasks/route";
import * as taskIdRoute from "@/app/api/learning/tasks/[id]/route";
import * as resourcesRoute from "@/app/api/learning/resources/route";
import * as resourceSearchRoute from "@/app/api/learning/resources/search/route";

/** Seed a job with a JD version, requirements, and an analysis with matches. */
function seedJob(userId: string, title: string, reqs: { term: string; category?: string; mandatory: "mandatory" | "preferred"; match?: { state: string; gapType?: string | null } }[], withAnalysis = true) {
  const now = nowIso();
  const jobId = newId();
  const jdv = newId();
  db().insert(schema.jobs).values({ id: jobId, userId, title, companyName: `${title} Co`, createdAt: now, updatedAt: now }).run();
  db().insert(schema.jdVersions).values({ id: jdv, userId, jobId, version: 1, rawText: "jd", contentHash: newId(), createdAt: now }).run();
  db().update(schema.jobs).set({ currentJdVersionId: jdv }).where(eq(schema.jobs.id, jobId)).run();
  const analysisId = newId();
  if (withAnalysis) db().insert(schema.analysisVersions).values({ id: analysisId, userId, jobId, jdVersionId: jdv, version: 1, createdAt: now }).run();
  for (const r of reqs) {
    const rid = newId();
    db().insert(schema.requirements).values({ id: rid, userId, jobId, jdVersionId: jdv, term: r.term, normalizedTerm: r.term.toLowerCase(), category: r.category ?? "skill", mandatoryState: r.mandatory, dedupKey: r.term.toLowerCase(), createdAt: now, updatedAt: now }).run();
    if (withAnalysis && r.match) db().insert(schema.matches).values({ id: newId(), userId, analysisVersionId: analysisId, requirementId: rid, state: r.match.state as any, gapType: r.match.gapType ?? null, evidenceIds: [] }).run();
  }
  return jobId;
}

describe("learning & roadmap (FR-25)", () => {
  const a = createTestUser("Alice");
  const b = createTestUser("Bob");
  let j1: string, j2: string, j3: string;
  beforeAll(() => {
    db().update(schema.preferences).set({ targetRoles: ["Data Engineer"] }).where(eq(schema.preferences.userId, a.user.id)).run();
    j1 = seedJob(a.user.id, "Data Engineer", [
      { term: "Spark", mandatory: "mandatory", match: { state: "none", gapType: "missing_skill" } },
      { term: "SQL", mandatory: "mandatory", match: { state: "supported" } },
    ]);
    j2 = seedJob(a.user.id, "Analytics Engineer", [
      { term: "Spark", mandatory: "preferred", match: { state: "partial", gapType: "missing_documentation" } },
      { term: "dbt", category: "tool", mandatory: "mandatory", match: { state: "none", gapType: "missing_skill" } },
    ]);
    j3 = seedJob(a.user.id, "ML Engineer", [{ term: "PyTorch", mandatory: "mandatory" }], false);
    actAs(a.token);
  });

  it("aggregates gaps with visible denominators (default: analysed, non-archived jobs)", async () => {
    const r = await callRoute(gapsRoute.GET as any, { url: "/api/learning/gaps" });
    expect(r.status).toBe(200);
    expect(r.data.sample.analysedJobs).toBe(2);
    expect(r.data.candidates.map((c: any) => c.id).sort()).toEqual([j1, j2, j3].sort());
    const spark = r.data.terms.find((t: any) => t.key === "spark");
    expect(spark).toMatchObject({ frequency: 2, sampleSize: 2, frequencyPct: 100, mandatory: 1, preferred: 1, skillGap: 1, documentationGap: 1, gapType: "skill_gap" });
    expect(spark.score).toBe(5.5); // j1 mandatory 3 × 1.5 (target role) + j2 preferred 1 × 1
    expect(r.data.terms.find((t: any) => t.key === "sql").gapType).toBe("covered");
    // Explicit selection including an unanalysed job shows it as excluded
    const sel = await callRoute(gapsRoute.GET as any, { url: `/api/learning/gaps?jobIds=${j1},${j3}&categories=all` });
    expect(sel.data.sample).toMatchObject({ selectedJobs: 2, analysedJobs: 1 });
    expect(sel.data.sample.excluded[0].jobId).toBe(j3);
    // Another user's job ids are ignored (never leak)
    actAs(b.token);
    const other = await callRoute(gapsRoute.GET as any, { url: `/api/learning/gaps?jobIds=${j1}` });
    expect(other.data.sample.selectedJobs).toBe(0);
    expect(other.data.terms).toEqual([]);
    actAs(a.token);
  });

  it("generates a learning plan via fixture and stores lessons, exercises, quizzes and milestones", async () => {
    const evidenceBefore = db().select().from(schema.evidence).where(eq(schema.evidence.userId, a.user.id)).all().length;
    const r = await callRoute(planRoute.POST as any, { body: { skills: ["spark", "dbt"] } });
    expect(r.status).toBe(200);
    expect(r.data.isFixture).toBe(true);
    const all = await callRoute(learningRoute.GET as any);
    const tasks = all.data.tasks.filter((t: any) => t.content.planId === r.data.planId);
    const types = new Set(tasks.map((t: any) => t.type));
    expect([...types].sort()).toEqual(["exercise", "lesson", "milestone", "quiz"]);
    const quiz = tasks.find((t: any) => t.type === "quiz" && t.skill === "Spark");
    expect(quiz.content.questions[0].options.length).toBeGreaterThan(1);
    expect(quiz.content.promptVersion).toBe("learning_plan@1");
    expect(quiz.priorityScore).toBe(5.5);
    expect(all.data.disclaimer).toMatch(/does not create professional experience/);

    // Marking done saves progress but never creates evidence.
    const lesson = tasks.find((t: any) => t.type === "lesson");
    const done = await callRoute(taskIdRoute.PATCH as any, { method: "PATCH", params: { id: lesson.id }, body: { status: "done" } });
    expect(done.data.task.status).toBe("done");
    expect(done.data.task.completedAt).toBeTruthy();
    expect(db().select().from(schema.evidence).where(eq(schema.evidence.userId, a.user.id)).all().length).toBe(evidenceBefore);

    const unknownSkill = await callRoute(planRoute.POST as any, { body: { skills: ["cobol"] } });
    expect(unknownSkill.status).toBe(400);
  });

  it("goals/milestones with target dates; resources via retrieval vs user-provided; ownership", async () => {
    const g = await callRoute(tasksRoute.POST as any, { body: { type: "goal", title: "Become a data engineer", targetDate: "2027-06-30", goal: "Land a DE role" } });
    expect(g.status).toBe(200);
    expect(g.data.task.targetDate).toBe("2027-06-30");
    const badDate = await callRoute(tasksRoute.POST as any, { body: { type: "goal", title: "x", targetDate: "next year" } });
    expect(badDate.status).toBe(400);

    const s = await callRoute(resourceSearchRoute.POST as any, { body: { skill: "Spark" } });
    expect(s.status).toBe(200);
    expect(s.data.created).toBeGreaterThan(0);
    const retrieved = s.data.resources.filter((x: any) => x.origin === "retrieved");
    expect(retrieved.every((x: any) => x.sourceId && x.verifiedAt && x.isFixture === true)).toBe(true);
    const sources = db().select().from(schema.sources).where(eq(schema.sources.userId, a.user.id)).all();
    expect(sources.length).toBeGreaterThanOrEqual(retrieved.length);
    const u = await callRoute(resourcesRoute.POST as any, { body: { skill: "Spark", title: "My notes", url: "https://example.com/notes" } });
    expect(u.data.resource).toMatchObject({ origin: "user", verifiedAt: null });

    actAs(b.token);
    expect((await callRoute(taskIdRoute.PATCH as any, { method: "PATCH", params: { id: g.data.task.id }, body: { status: "done" } })).status).toBe(404);
    expect((await callRoute(taskIdRoute.DELETE as any, { method: "DELETE", params: { id: g.data.task.id } })).status).toBe(404);
    expect((await callRoute(learningRoute.GET as any)).data.tasks).toHaveLength(0);
    actAs(a.token);
  });
});
