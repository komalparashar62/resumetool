import { describe, it, expect } from "vitest";
import { createTestUser, actAs, callRoute, db, schema } from "../helpers";
import { and, eq } from "drizzle-orm";
import { newId, nowIso } from "@/lib/util";
import { GET as getPlan, POST as generateRoute, PATCH as patchPlan } from "@/app/api/jobs/[id]/interview-plan/route";
import { POST as refreshRoute } from "@/app/api/jobs/[id]/interview-plan/refresh-research/route";
import { POST as addTaskRoute } from "@/app/api/jobs/[id]/interview-plan/tasks/route";
import { GET as listPlansRoute } from "@/app/api/interview-plans/route";
import { POST as addQuestionRoute } from "@/app/api/interview-plans/[id]/questions/route";
import { PATCH as patchQuestion, DELETE as deleteQuestion } from "@/app/api/interview-questions/[id]/route";
import { POST as storyRoute } from "@/app/api/interview-questions/[id]/story/route";
import { PATCH as patchTask, DELETE as deleteTask } from "@/app/api/prep-tasks/[id]/route";
import { generateInterviewPlan } from "@/lib/services/interview";
import { runCompanyResearch } from "@/lib/services/research";
import { slugKey } from "@/lib/interview/schedule";
import { NEEDS_EVIDENCE_GAP, RESEARCH_UNAVAILABLE_GAP } from "@/lib/interview/validate";

const now = () => nowIso();

function setup(name = "Prep User") {
  const { user, token } = createTestUser(name);
  const d = db();
  const evId = newId();
  d.insert(schema.evidence).values({ id: evId, userId: user.id, claim: "Launched a self-serve onboarding flow used by 40 teams", status: "approved", createdAt: now(), updatedAt: now() }).run();
  d.insert(schema.evidence).values({ id: newId(), userId: user.id, claim: "DRAFT claim that must never be used", status: "draft", createdAt: now(), updatedAt: now() }).run();
  const storyId = newId();
  d.insert(schema.stories).values({ id: storyId, userId: user.id, title: "Onboarding launch", situation: "Churn in week 1", action: "Led discovery", result: null, evidenceIds: [evId], status: "approved", createdAt: now(), updatedAt: now() }).run();
  const jobId = newId();
  d.insert(schema.jobs).values({ id: jobId, userId: user.id, title: "Product Manager", companyName: "Hooli", createdAt: now(), updatedAt: now() }).run();
  return { user, token, evId, storyId, jobId };
}

function addAnalysis(userId: string, jobId: string) {
  const d = db();
  const jdv = newId();
  d.insert(schema.jdVersions).values({ id: jdv, userId, jobId, version: 1, rawText: "We need SQL and pricing experience.", contentHash: "h", createdAt: now() }).run();
  d.update(schema.jobs).set({ currentJdVersionId: jdv }).where(eq(schema.jobs.id, jobId)).run();
  const av = newId();
  d.insert(schema.analysisVersions).values({ id: av, userId, jobId, jdVersionId: jdv, version: 1, gaps: ["Pricing strategy"], createdAt: now() }).run();
  const r1 = newId();
  d.insert(schema.requirements).values({ id: r1, userId, jobId, jdVersionId: jdv, term: "SQL", normalizedTerm: "sql", category: "skill", mandatoryState: "mandatory", dedupKey: "sql", createdAt: now(), updatedAt: now() }).run();
  d.insert(schema.matches).values({ id: newId(), userId, analysisVersionId: av, requirementId: r1, state: "none" }).run();
}

describe("interview preparation (FR-14/FR-15)", () => {
  it("works with no research: company questions flagged, personalised answers reference evidence or become follow-ups", async () => {
    const { user, token, evId, storyId, jobId } = setup();
    actAs(token);
    const r = await callRoute(generateRoute as any, { params: { id: jobId }, body: {} });
    expect(r.status).toBe(200);
    const { plan, questions, tasks } = r.data;
    expect(plan.status).toBe("succeeded");
    expect(plan.version).toBe(1);
    expect(plan.isFixture).toBe(true);
    expect(plan.extras.researchAvailable).toBe(false);
    expect(r.data.researchAvailable).toBe(false);

    const shipped = questions.find((q: any) => q.question.includes("product you shipped"));
    expect(shipped.evidenceIds).toEqual([evId]);
    expect(shipped.storyIds).toEqual([storyId]);
    expect(shipped.isHypothetical).toBe(false);
    expect(r.data.evidence[evId].claim).toMatch(/self-serve onboarding/);
    const noEvidence = questions.find((q: any) => q.question.includes("led without authority"));
    expect(noEvidence.status).toBe("needs_evidence");
    expect(noEvidence.answerOutline).toBeNull();
    expect(noEvidence.gaps[0]).toBe(NEEDS_EVIDENCE_GAP);
    // every non-hypothetical question either cites evidence/stories or is converted to a follow-up
    for (const q of questions.filter((x: any) => !x.isHypothetical)) expect(q.evidenceIds.length + q.storyIds.length > 0 || q.status === "needs_evidence").toBe(true);
    const company = questions.find((q: any) => q.category === "company_specific");
    expect(company.gaps).toContain(RESEARCH_UNAVAILABLE_GAP);
    expect(plan.extras.questionBasis[company.id].basis).toBe("inferred");
    // rounds are inferred (no research reported them)
    expect(plan.rounds.every((x: any) => x.reported === false)).toBe(true);
    // schedule: default 7-day sequence with core categories
    expect(plan.extras.schedule).toMatchObject({ dateKnown: false, days: 7 });
    expect(tasks.find((t: any) => t.taskKey === "company_research").title).toMatch(/unavailable/);
    for (const c of ["company_research", "story_review", "case", "metrics", "readiness"]) expect(tasks.some((t: any) => t.category === c)).toBe(true);
    // extras without invented compensation numbers
    expect(plan.extras.compensationPrep).not.toMatch(/\d/);
    expect(plan.extras.questionsForRecruiter.length).toBeGreaterThan(0);
    expect(db().select().from(schema.jobs).where(eq(schema.jobs.id, jobId)).get()!.prepStatus).toBe("succeeded");
    // drafts are never sent: the fixture can only see approved evidence aliases
    const aiJob = db().select().from(schema.aiJobs).where(and(eq(schema.aiJobs.userId, user.id), eq(schema.aiJobs.workflow, "interview_prep"))).get()!;
    expect(aiJob.status).toBe("succeeded");
  });

  it("uses previous interview feedback (real questions and lessons) and JD gaps", async () => {
    const { user, token, jobId } = setup();
    actAs(token);
    addAnalysis(user.id, jobId);
    db().insert(schema.interviewFeedback).values({ id: newId(), userId: user.id, jobId, round: "Recruiter screen", questions: [{ question: "Why are you leaving your current role?", answer: null }, { question: "Walk me through a pricing decision.", answer: null }], lessons: "Be concise about motivation.", outcome: "passed", createdAt: now(), updatedAt: now() }).run();
    const plan = await generateInterviewPlan(user.id, jobId);
    const view = (await callRoute(getPlan as any, { params: { id: jobId } })).data;
    expect((plan.extras as any).feedbackUsed).toBe(1);
    expect((plan.extras as any).feedbackLessons).toContain("Be concise about motivation.");
    const fq = view.questions.filter((q: any) => q.source === "feedback").map((q: any) => q.question);
    expect(fq).toEqual(expect.arrayContaining(["Why are you leaving your current role?", "Walk me through a pricing decision."]));
    expect(view.tasks.some((t: any) => t.taskKey === "gap:sql")).toBe(true);
    expect(view.tasks.some((t: any) => t.taskKey === "gap:pricing-strategy")).toBe(true);
    expect(plan.analysisVersionId).toBeTruthy();
  });

  it("retains task completion, manual tasks and answers across regeneration and research refresh", async () => {
    const { user, token, jobId } = setup();
    actAs(token);
    const first = (await callRoute(generateRoute as any, { params: { id: jobId }, body: {} })).data;
    const storyTask = first.tasks.find((t: any) => t.taskKey === "story_review");
    expect((await callRoute(patchTask as any, { params: { id: storyTask.id }, body: { completed: true } })).data.task.completedAt).toBeTruthy();
    const manual = (await callRoute(addTaskRoute as any, { params: { id: jobId }, body: { title: "Call former colleague for referral", dueDate: "2026-12-12" } })).data.task;
    expect(manual.origin).toBe("manual");
    const shipped = first.questions.find((q: any) => q.question.includes("product you shipped"));
    const ans = await callRoute(patchQuestion as any, { params: { id: shipped.id }, body: { userAnswer: "My real answer about onboarding." } });
    expect(ans.data.question.status).toBe("answered");
    const own = (await callRoute(addQuestionRoute as any, { params: { id: first.plan.id }, body: { question: "How do you work with design?", category: "execution" } })).data.question;
    expect(own.source).toBe("user");

    const second = (await callRoute(generateRoute as any, { params: { id: jobId }, body: {} })).data;
    expect(second.plan.version).toBe(2);
    expect(second.versions.length).toBe(2);
    const st = second.tasks.find((t: any) => t.taskKey === "story_review");
    expect(st.id).toBe(storyTask.id);
    expect(st.completedAt).toBeTruthy();
    expect(second.tasks.find((t: any) => t.id === manual.id)).toBeTruthy();
    expect(second.questions.find((q: any) => q.question.includes("product you shipped")).userAnswer).toBe("My real answer about onboarding.");
    expect(second.questions.some((q: any) => q.question === "How do you work with design?")).toBe(true);
    expect(second.plan.extras.revision).toMatchObject({ fromVersion: 1, preservedCompletedTasks: 1 });
    expect(second.revisionSummary.tasksCompleted).toBe(1);

    // Interview date soon → schedule compressed, completion kept
    const soon = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
    const patched = (await callRoute(patchPlan as any, { params: { id: jobId }, body: { interviewDate: soon, hoursPerDay: 4, rounds: [{ name: "Recruiter screen", type: "recruiter_screen", reported: true }] } })).data;
    expect(patched.plan.extras.schedule).toMatchObject({ dateKnown: true, days: 2, compressed: true });
    expect(patched.tasks.find((t: any) => t.taskKey === "story_review").completedAt).toBeTruthy();
    expect(patched.plan.rounds[0]).toMatchObject({ name: "Recruiter screen", reported: true });
    expect(patched.tasks.some((t: any) => t.taskKey === `round:${slugKey(patched.plan.rounds[0].id)}` && t.isInferred === false)).toBe(true);

    // Research arrives → only company-specific questions are regenerated; rounds/answers/tasks kept
    const research = await runCompanyResearch(user.id, { jobId });
    expect(research.status).toBe("succeeded");
    expect((await callRoute(getPlan as any, { params: { id: jobId } })).data.newerResearch).toBe(true);
    const refreshed = (await callRoute(refreshRoute as any, { params: { id: jobId } })).data;
    expect(refreshed.plan.version).toBe(3);
    expect(refreshed.plan.researchVersionId).toBe(research.id);
    const companyQs = refreshed.questions.filter((q: any) => q.category === "company_specific");
    expect(companyQs.length).toBeGreaterThan(0);
    expect(companyQs.every((q: any) => !q.gaps.includes(RESEARCH_UNAVAILABLE_GAP))).toBe(true);
    expect(companyQs.some((q: any) => refreshed.plan.extras.questionBasis[q.id]?.basis === "reported")).toBe(true);
    expect(refreshed.questions.find((q: any) => q.question.includes("product you shipped")).userAnswer).toBe("My real answer about onboarding.");
    expect(refreshed.plan.rounds[0].name).toBe("Recruiter screen");
    expect(refreshed.plan.interviewDate).toBe(soon);
    expect(refreshed.tasks.find((t: any) => t.taskKey === "story_review").completedAt).toBeTruthy();
    expect(refreshed.tasks.find((t: any) => t.taskKey === "company_research").title).not.toMatch(/unavailable/);

    // Plans list shows completion
    const list = (await callRoute(listPlansRoute as any)).data.plans;
    expect(list[0]).toMatchObject({ version: 3, interviewDate: soon, tasksCompleted: 1 });
    expect(list[0].completionPercent).toBe(Math.round((1 / list[0].tasksTotal) * 100));
  });

  it("saves an answer as a draft STAR story; generated tasks cannot be deleted", async () => {
    const { user, token, jobId } = setup();
    actAs(token);
    const v = (await callRoute(generateRoute as any, { params: { id: jobId }, body: {} })).data;
    const q = v.questions[0];
    expect((await callRoute(storyRoute as any, { params: { id: q.id }, body: {} })).status).toBe(400);
    const s = await callRoute(storyRoute as any, { params: { id: q.id }, body: { situation: "Week-1 churn was high", action: "I ran interviews", result: null } });
    expect(s.status).toBe(200);
    expect(s.data.story).toMatchObject({ status: "draft", situation: "Week-1 churn was high", result: null });
    expect(s.data.story.potentialQuestions).toEqual([q.question]);
    expect((await callRoute(deleteTask as any, { params: { id: v.tasks[0].id } })).status).toBe(400);
    expect((await callRoute(deleteQuestion as any, { params: { id: q.id } })).status).toBe(400);
    expect((await callRoute(patchPlan as any, { params: { id: jobId }, body: { interviewDate: "12/20/2026" } })).status).toBe(400);
    const count = db().select().from(schema.stories).where(eq(schema.stories.userId, user.id)).all().length;
    expect(count).toBe(2);
  });

  it("without an AI provider: schedule still built, explicit status, manual questions possible", async () => {
    const { token, jobId } = setup();
    actAs(token);
    const orig = process.env.CAREEROS_FIXTURE_AI;
    process.env.CAREEROS_FIXTURE_AI = "0";
    try {
      const r = (await callRoute(generateRoute as any, { params: { id: jobId }, body: {} })).data;
      expect(r.plan.status).toBe("partial");
      expect(r.plan.extras.error).toMatch(/AI provider is not configured/);
      expect(r.questions).toEqual([]);
      expect(r.tasks.length).toBeGreaterThan(4);
      const q = await callRoute(addQuestionRoute as any, { params: { id: r.plan.id }, body: { question: "Tell me about yourself", category: "hr" } });
      expect(q.status).toBe(200);
    } finally {
      process.env.CAREEROS_FIXTURE_AI = orig;
    }
  });

  it("denies access to other users' plans, questions and tasks (404)", async () => {
    const { token, jobId } = setup();
    actAs(token);
    const v = (await callRoute(generateRoute as any, { params: { id: jobId }, body: {} })).data;
    const other = createTestUser("Other");
    actAs(other.token);
    expect((await callRoute(getPlan as any, { params: { id: jobId } })).status).toBe(404);
    expect((await callRoute(generateRoute as any, { params: { id: jobId }, body: {} })).status).toBe(404);
    expect((await callRoute(patchPlan as any, { params: { id: jobId }, body: { hoursPerDay: 2 } })).status).toBe(404);
    expect((await callRoute(refreshRoute as any, { params: { id: jobId } })).status).toBe(404);
    expect((await callRoute(addTaskRoute as any, { params: { id: jobId }, body: { title: "x" } })).status).toBe(404);
    expect((await callRoute(patchQuestion as any, { params: { id: v.questions[0].id }, body: { userAnswer: "x" } })).status).toBe(404);
    expect((await callRoute(storyRoute as any, { params: { id: v.questions[0].id }, body: { action: "x" } })).status).toBe(404);
    expect((await callRoute(addQuestionRoute as any, { params: { id: v.plan.id }, body: { question: "x", category: "hr" } })).status).toBe(404);
    expect((await callRoute(patchTask as any, { params: { id: v.tasks[0].id }, body: { completed: true } })).status).toBe(404);
    expect((await callRoute(listPlansRoute as any)).data.plans).toEqual([]);
  });
});
