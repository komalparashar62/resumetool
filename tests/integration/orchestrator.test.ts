import { describe, it, expect, beforeAll } from "vitest";
import { eq } from "drizzle-orm";
import { createTestUser, actAs, callRoute, db, schema } from "../helpers";
import { newId, nowIso } from "@/lib/util";
import { createJob } from "@/lib/services/jobs";
import { executeRun, getRun } from "@/lib/services/orchestrator";
import { recordEvidenceRevision } from "@/lib/services/context";
import * as prepare from "@/app/api/jobs/[id]/prepare/route";
import * as runsForJob from "@/app/api/jobs/[id]/runs/route";
import * as runRoute from "@/app/api/runs/[id]/route";
import * as cancelRoute from "@/app/api/runs/[id]/cancel/route";
import * as retryRoute from "@/app/api/runs/[id]/retry/route";

const JD = `Senior Product Manager — Acme Analytics (London, UK, hybrid)
We are looking for a Senior Product Manager to own our analytics platform roadmap.
Requirements:
- 5+ years of product management experience (required)
- Experience with B2B SaaS analytics products (required)
- SQL and data analysis skills (required)
- Experience running A/B experiments (preferred)
- Stakeholder management across engineering and design
Benefits: hybrid working, pension.`;

function seedApprovedProfile(userId: string) {
  const now = nowIso();
  const expId = newId();
  db()
    .insert(schema.experiences)
    .values({ id: expId, userId, employer: "Example Corp", title: "Product Manager", startDate: "2018-01", isCurrent: true, status: "approved", approvedAt: now, createdAt: now, updatedAt: now })
    .run();
  const claims = [
    "Led the roadmap for a B2B SaaS analytics dashboard used by 300 enterprise customers.",
    "Wrote SQL queries to analyse product usage and prioritise features.",
    "Ran A/B experiments on onboarding flows with engineering and design.",
  ];
  for (const claim of claims) {
    const id = newId();
    db()
      .insert(schema.evidence)
      .values({ id, userId, parentType: "experience", parentId: expId, kind: "achievement", claim, contribution: "individual", skillNames: [], status: "approved", approvedAt: now, createdAt: now, updatedAt: now } as any)
      .run();
    recordEvidenceRevision(userId, db().select().from(schema.evidence).where(eq(schema.evidence.id, id)).get()!);
  }
  db()
    .insert(schema.skills)
    .values({ id: newId(), userId, name: "SQL", status: "approved", approvedAt: now, createdAt: now, updatedAt: now } as any)
    .run();
}

async function waitForRun(token: string, runId: string) {
  for (let i = 0; i < 200; i++) {
    actAs(token);
    const r = await callRoute(runRoute.GET, { params: { id: runId } });
    if (r.data.run && r.data.run.status !== "running" && r.data.run.status !== "queued") return r.data.run;
    await new Promise((res) => setTimeout(res, 50));
  }
  throw new Error("run did not finish");
}

describe("Prepare application orchestration", () => {
  let owner: ReturnType<typeof createTestUser>;
  let other: ReturnType<typeof createTestUser>;
  let jobId: string;

  beforeAll(async () => {
    owner = createTestUser("Owner");
    other = createTestUser("Other");
    seedApprovedProfile(owner.user.id);
    const { job } = await createJob(owner.user.id, { text: JD, title: "Senior Product Manager", company: "Acme Analytics", location: "London, UK" });
    jobId = job.id;
  });

  it("runs every step, saves results and never auto-submits", async () => {
    actAs(owner.token);
    const start = await callRoute(prepare.POST, { params: { id: jobId }, body: { idempotencyKey: "key-123456789" } });
    expect(start.status).toBe(200);
    const run = await waitForRun(owner.token, start.data.run.id);
    const byKey = Object.fromEntries(run.steps.map((s: any) => [s.key, s]));
    for (const k of ["tracker", "extract", "match", "resume", "claim_review", "recruiter_review", "research", "interview_prep"]) {
      expect(byKey[k].status, `${k}: ${byKey[k].error}`).toBe("succeeded");
    }
    expect(run.status).toBe("succeeded");
    expect(run.nextAction).toBeTruthy();
    expect(byKey.resume.outputRef.resumeVersionId).toBeTruthy();

    // Results are persisted and linked to the job
    const resume = db().select().from(schema.resumeVersions).where(eq(schema.resumeVersions.id, byKey.resume.outputRef.resumeVersionId)).get();
    expect(resume?.jobId).toBe(jobId);
    const app = db().select().from(schema.applications).where(eq(schema.applications.jobId, jobId)).all();
    expect(app.length).toBe(1);
    // Never auto-applies: job status is not advanced beyond preparation
    const job = db().select().from(schema.jobs).where(eq(schema.jobs.id, jobId)).get()!;
    expect(["saved", "analysed", "preparing"]).toContain(job.status);

    // Idempotent: same key returns the same run
    actAs(owner.token);
    const again = await callRoute(prepare.POST, { params: { id: jobId }, body: { idempotencyKey: "key-123456789" } });
    expect(again.data.run.id).toBe(run.id);

    const latest = await callRoute(runsForJob.GET, { params: { id: jobId } });
    expect(latest.data.run.id).toBe(run.id);
  });

  it("hides runs from other users", async () => {
    actAs(owner.token);
    const latest = await callRoute(runsForJob.GET, { params: { id: jobId } });
    actAs(other.token);
    expect((await callRoute(runRoute.GET, { params: { id: latest.data.run.id } })).status).toBe(404);
    expect((await callRoute(prepare.POST, { params: { id: jobId }, body: {} })).status).toBe(404);
    expect((await callRoute(cancelRoute.POST, { params: { id: latest.data.run.id }, body: {} })).status).toBe(404);
  });

  it("reports partial completion when the AI provider is missing, and retries only failed steps", async () => {
    const prev = process.env.CAREEROS_FIXTURE_AI;
    process.env.CAREEROS_FIXTURE_AI = "0";
    try {
      actAs(owner.token);
      const start = await callRoute(prepare.POST, { params: { id: jobId }, body: {} });
      const run = await waitForRun(owner.token, start.data.run.id);
      const byKey = Object.fromEntries(run.steps.map((s: any) => [s.key, s]));
      expect(byKey.tracker.status).toBe("succeeded");
      expect(byKey.extract.status).toBe("failed");
      expect(byKey.extract.error).toMatch(/provider|configured/i);
      expect(byKey.resume.status).toBe("cancelled");
      expect(run.status).toBe("partial");
      expect(run.nextAction).toMatch(/Settings/);
      // Previously generated resume is untouched
      expect(db().select().from(schema.resumeVersions).where(eq(schema.resumeVersions.jobId, jobId)).all().length).toBeGreaterThan(0);

      process.env.CAREEROS_FIXTURE_AI = prev;
      actAs(owner.token);
      const retried = await callRoute(retryRoute.POST, { params: { id: run.id }, body: {} });
      expect(retried.status).toBe(200);
      const done = await waitForRun(owner.token, run.id);
      expect(done.steps.find((s: any) => s.key === "tracker").startedAt).toBe(byKey.tracker.startedAt); // not re-run
      expect(done.steps.find((s: any) => s.key === "extract").status).toBe("succeeded");
      expect(done.status).toBe("succeeded");
    } finally {
      process.env.CAREEROS_FIXTURE_AI = prev;
    }
  });

  it("cancels queued steps", async () => {
    const userId = owner.user.id;
    const job = db().select().from(schema.jobs).where(eq(schema.jobs.id, jobId)).get()!;
    const now = nowIso();
    const runId = newId();
    db()
      .insert(schema.runs)
      .values({
        id: runId,
        userId,
        jobId,
        jdVersionId: job.currentJdVersionId!,
        status: "running",
        steps: ["tracker", "extract", "match", "research", "resume", "claim_review", "recruiter_review", "interview_prep"].map((key) => ({ key: key as any, label: key, status: "queued" as const })),
        cancelRequested: false,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    actAs(owner.token);
    const c = await callRoute(cancelRoute.POST, { params: { id: runId }, body: {} });
    expect(c.status).toBe(200);
    expect(c.data.run.status).toBe("cancelled");
    await executeRun(userId, runId); // nothing queued → nothing runs
    expect(getRun(userId, runId).steps.every((s) => s.status === "cancelled")).toBe(true);
  });

  it("rejects bad retry input", async () => {
    actAs(owner.token);
    const latest = await callRoute(runsForJob.GET, { params: { id: jobId } });
    const r = await callRoute(retryRoute.POST, { params: { id: latest.data.run.id }, body: { steps: ["nope"] } });
    expect(r.status).toBe(400);
  });
});
