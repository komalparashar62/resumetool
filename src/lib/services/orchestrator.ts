import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "../db";
import type { RunStep, TaskStatus } from "../db/schema";
import { newId, nowIso } from "../util";
import { AppError, badRequest, notFound } from "../errors";
import { getOwned } from "./ownership";
import { ensurePrimaryApplication } from "./jobStatus";
import { audit } from "../audit";
import { extractJob, analyseJob } from "./jobs";
import { generateResume, reviewClaims, runRecruiterReview } from "./resume";
import { runCompanyResearch } from "./research";
import { generateInterviewPlan, refreshInterviewPlanWithResearch } from "./interview";

/**
 * "Prepare application" one-click orchestration (PRD §12.3).
 *
 *   A extract ──► B match ──► resume ──► claim_review ──► recruiter_review
 *            │            └─► interview_prep (refreshes company questions when research arrives)
 *            └─► research (parallel; failure never blocks resume work)
 *   tracker: primary application record created immediately.
 *
 * Each step saves its own result transactionally as soon as it finishes. Never auto-approves evidence,
 * submits applications, sends messages, connects accounts or marks drafts validated.
 */

const STEP_DEFS: { key: RunStep["key"]; label: string }[] = [
  { key: "tracker", label: "Create application record" },
  { key: "extract", label: "Extract requirements & job details" },
  { key: "match", label: "Match evidence & score fit" },
  { key: "research", label: "Company research" },
  { key: "resume", label: "Draft tailored resume" },
  { key: "claim_review", label: "Review resume claims" },
  { key: "recruiter_review", label: "Recruiter & hiring-manager review" },
  { key: "interview_prep", label: "Interview preparation" },
];

const DEPENDS: Record<RunStep["key"], RunStep["key"][]> = {
  tracker: [],
  extract: [],
  match: ["extract"],
  research: ["extract"],
  resume: ["match"],
  claim_review: ["resume"],
  recruiter_review: ["claim_review"],
  interview_prep: ["match"],
};

type Run = typeof schema.runs.$inferSelect;

function loadRun(runId: string): Run {
  const r = getDb().select().from(schema.runs).where(eq(schema.runs.id, runId)).get();
  if (!r) throw notFound("Run");
  return r;
}

/** Atomic read-modify-write of one step (better-sqlite3 calls are synchronous, so this cannot interleave). */
function patchStep(runId: string, key: RunStep["key"], patch: Partial<RunStep>) {
  const db = getDb();
  const run = loadRun(runId);
  const steps = run.steps.map((s) => (s.key === key ? { ...s, ...patch } : s));
  db.update(schema.runs).set({ steps, updatedAt: nowIso() }).where(eq(schema.runs.id, runId)).run();
}

function overallStatus(steps: RunStep[]): TaskStatus {
  if (steps.some((s) => s.status === "running" || s.status === "queued")) return "running";
  if (steps.every((s) => s.status === "succeeded")) return "succeeded";
  if (steps.every((s) => s.status === "cancelled" || s.status === "succeeded") && steps.some((s) => s.status === "cancelled")) return "cancelled";
  if (steps.some((s) => s.status === "succeeded")) return "partial";
  return "failed";
}

function errorText(e: unknown): string {
  if (e instanceof AppError) return e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}

function suggestNextAction(userId: string, run: Run): string {
  const db = getDb();
  const job = db.select().from(schema.jobs).where(eq(schema.jobs.id, run.jobId)).get();
  const step = (k: RunStep["key"]) => run.steps.find((s) => s.key === k);
  const approvedEvidence = db
    .select({ id: schema.evidence.id })
    .from(schema.evidence)
    .where(and(eq(schema.evidence.userId, userId), eq(schema.evidence.status, "approved")))
    .all().length;
  const failed = run.steps.filter((s) => s.status === "failed");
  // Name every missing prerequisite behind the failures, each pointing at where to fix it.
  const errors = failed.map((s) => s.error ?? "");
  const aiMissing = errors.some((e) => /no ai provider|ai provider.*not configured/i.test(e));
  const searchMissing = errors.some((e) => /web search is not configured|no web search provider/i.test(e));
  const fixes: string[] = [];
  if (aiMissing) fixes.push("configure an AI provider in Settings → Providers (or continue manually)");
  if (!approvedEvidence) fixes.push("approve your experience and evidence in Career Profile so matching and resume drafting have facts to use");
  if (searchMissing) fixes.push("add a web search provider in Settings → Providers (Tavily has a free tier), or paste sources and notes into Company research");
  if (fixes.length) {
    const list = fixes.length === 1 ? fixes[0] : `${fixes.slice(0, -1).join("; ")}; and ${fixes[fixes.length - 1]}`;
    return `${list.charAt(0).toUpperCase()}${list.slice(1)}. Then retry the failed steps.`;
  }
  if (step("resume")?.status === "succeeded") {
    if (job && !job.locationConfirmed) return "Confirm the job location (Overview) before a country-specific export, then review the resume claims and export.";
    return "Review the resume draft and its flagged claims, validate, and export when you are satisfied.";
  }
  if (failed.length) return `Retry the failed step(s): ${failed.map((s) => s.label).join(", ")} — or continue with the parts that succeeded.`;
  return "Review the analysis and drafts.";
}

function finalize(userId: string, runId: string) {
  const run = loadRun(runId);
  const status = overallStatus(run.steps);
  getDb()
    .update(schema.runs)
    .set({ status, nextAction: status === "running" ? null : suggestNextAction(userId, run), updatedAt: nowIso() })
    .where(eq(schema.runs.id, runId))
    .run();
}

/** Create a run (or return the in-flight/idempotent one) and start executing it in the background. */
export function startPrepareRun(userId: string, jobId: string, opts: { idempotencyKey?: string | null; awaitCompletion?: false } = {}): Run {
  const db = getDb();
  const job = getOwned(schema.jobs, jobId, userId, "Job");
  if (!job.currentJdVersionId) throw badRequest("This job has no job description text yet. Paste the description first.");
  if (opts.idempotencyKey) {
    const existing = db.select().from(schema.runs).where(and(eq(schema.runs.userId, userId), eq(schema.runs.idempotencyKey, opts.idempotencyKey))).get();
    if (existing) return existing;
  }
  const inflight = db
    .select()
    .from(schema.runs)
    .where(and(eq(schema.runs.userId, userId), eq(schema.runs.jobId, jobId), inArray(schema.runs.status, ["queued", "running"])))
    .get();
  if (inflight) return inflight;
  const now = nowIso();
  const run: Run = {
    id: newId(),
    userId,
    jobId,
    jdVersionId: job.currentJdVersionId,
    status: "running",
    steps: STEP_DEFS.map((d) => ({ key: d.key, label: d.label, status: "queued", error: null, startedAt: null, finishedAt: null, outputRef: null })),
    idempotencyKey: opts.idempotencyKey ?? null,
    cancelRequested: false,
    nextAction: null,
    createdAt: now,
    updatedAt: now,
  };
  db.insert(schema.runs).values(run).run();
  audit(userId, "run.started", "job", jobId, { runId: run.id });
  void executeRun(userId, run.id).catch((e) => console.error("[careeros] run failed unexpectedly:", errorText(e)));
  return run;
}

type StepFn = () => Promise<Record<string, string> | void>;

async function runStep(userId: string, runId: string, key: RunStep["key"], fn: StepFn): Promise<boolean> {
  const run = loadRun(runId);
  if (run.cancelRequested) {
    patchStep(runId, key, { status: "cancelled", finishedAt: nowIso() });
    return false;
  }
  patchStep(runId, key, { status: "running", startedAt: nowIso(), error: null });
  try {
    const out = await fn();
    patchStep(runId, key, { status: "succeeded", finishedAt: nowIso(), outputRef: out ?? null });
    return true;
  } catch (e) {
    patchStep(runId, key, { status: "failed", finishedAt: nowIso(), error: errorText(e) });
    return false;
  }
}

/**
 * Execute (or resume) a run. Only steps that are queued run; succeeded steps are kept (prior good versions).
 * Exported for tests and retries.
 */
export async function executeRun(userId: string, runId: string): Promise<Run> {
  const run0 = loadRun(runId);
  const jobId = run0.jobId;
  const want = (k: RunStep["key"]) => loadRun(runId).steps.find((s) => s.key === k)?.status === "queued";
  const ok = (k: RunStep["key"]) => loadRun(runId).steps.find((s) => s.key === k)?.status === "succeeded";
  const skipDependents = (k: RunStep["key"], reason: string) => {
    const blocked = new Set<RunStep["key"]>([k]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const [step, deps] of Object.entries(DEPENDS) as [RunStep["key"], RunStep["key"][]][]) {
        if (!blocked.has(step) && deps.some((d) => blocked.has(d))) {
          blocked.add(step);
          grew = true;
        }
      }
    }
    blocked.delete(k);
    for (const b of blocked) if (want(b)) patchStep(runId, b, { status: "cancelled", error: reason, finishedAt: nowIso() });
  };

  if (want("tracker")) {
    await runStep(userId, runId, "tracker", async () => ({ applicationId: ensurePrimaryApplication(userId, jobId).id }));
  }

  if (want("extract")) {
    const good = await runStep(userId, runId, "extract", async () => {
      const r = await extractJob(userId, jobId, { runId });
      return { requirements: String(r.requirements.length) };
    });
    if (!good) skipDependents("extract", "Skipped: requirement extraction did not complete.");
  }

  // Research starts as soon as job details are known and runs in parallel with everything else.
  let researchDone: Promise<boolean> = Promise.resolve(ok("research"));
  if (want("research") && ok("extract")) {
    researchDone = runStep(userId, runId, "research", async () => {
      const v = await runCompanyResearch(userId, { jobId, runId });
      if (v.status === "failed") throw new AppError("research_unavailable", v.error ?? "Company research unavailable");
      return { researchVersionId: v.id };
    });
  }

  if (want("match") && ok("extract")) {
    const good = await runStep(userId, runId, "match", async () => ({ analysisVersionId: (await analyseJob(userId, jobId, { runId })).id }));
    if (!good) skipDependents("match", "Skipped: matching did not complete.");
  }

  const resumeChain = (async () => {
    if (want("resume") && ok("match")) {
      const good = await runStep(userId, runId, "resume", async () => ({ resumeVersionId: (await generateResume(userId, jobId, { runId })).id }));
      if (!good) skipDependents("resume", "Skipped: resume draft did not complete.");
    }
    const resumeVersionId = () => loadRun(runId).steps.find((s) => s.key === "resume")?.outputRef?.resumeVersionId;
    if (want("claim_review") && ok("resume") && resumeVersionId()) {
      const good = await runStep(userId, runId, "claim_review", async () => {
        await reviewClaims(userId, resumeVersionId()!, { runId });
        return { resumeVersionId: resumeVersionId()! };
      });
      if (!good) skipDependents("claim_review", "Skipped: claim review did not complete.");
    }
    if (want("recruiter_review") && ok("claim_review") && resumeVersionId()) {
      await runStep(userId, runId, "recruiter_review", async () => {
        const rv = await runRecruiterReview(userId, resumeVersionId()!, { runId });
        return { reviewId: (rv as { id: string }).id };
      });
    }
  })();

  const prepChain = (async () => {
    if (want("interview_prep") && ok("match")) {
      const researchFinishedBefore = ok("research");
      const good = await runStep(userId, runId, "interview_prep", async () => {
        const plan = await generateInterviewPlan(userId, jobId, { runId });
        // The plan (schedule + manual question slots) is saved even without AI; report that honestly.
        if (plan.status !== "succeeded") throw new AppError("interview_prep_partial", "Prep schedule saved, but AI questions could not be generated. Add your own questions on the Interview tab or retry.");
        return { planId: plan.id };
      });
      if (good && !researchFinishedBefore) {
        // Refresh company-specific questions once research arrives (if it succeeds).
        if (await researchDone) {
          try {
            await refreshInterviewPlanWithResearch(userId, jobId);
          } catch (e) {
            console.error("[careeros] interview refresh after research failed:", errorText(e));
          }
        }
      }
    }
  })();

  await Promise.allSettled([resumeChain, prepChain, researchDone]);
  // Anything still queued could not run (dependency failed earlier or cancelled).
  for (const s of loadRun(runId).steps) if (s.status === "queued") patchStep(runId, s.key, { status: "cancelled", error: s.error ?? "Not run.", finishedAt: nowIso() });
  finalize(userId, runId);
  return loadRun(runId);
}

export function getRun(userId: string, runId: string): Run {
  return getOwned(schema.runs, runId, userId, "Run");
}

export function latestRunForJob(userId: string, jobId: string): Run | null {
  getOwned(schema.jobs, jobId, userId, "Job");
  return getDb().select().from(schema.runs).where(and(eq(schema.runs.userId, userId), eq(schema.runs.jobId, jobId))).orderBy(desc(schema.runs.createdAt)).get() ?? null;
}

/** Request cancellation: steps not yet started are cancelled; running steps finish and save their result. */
export function cancelRun(userId: string, runId: string): Run {
  const run = getRun(userId, runId);
  getDb().update(schema.runs).set({ cancelRequested: true, updatedAt: nowIso() }).where(eq(schema.runs.id, runId)).run();
  for (const s of run.steps) if (s.status === "queued") patchStep(runId, s.key, { status: "cancelled", finishedAt: nowIso(), error: "Cancelled by you." });
  finalize(userId, runId);
  return loadRun(runId);
}

/** Retry failed/cancelled steps (and their dependents), keeping succeeded steps and their outputs. */
export function retryRun(userId: string, runId: string, opts: { steps?: RunStep["key"][] } = {}): Run {
  const run = getRun(userId, runId);
  if (run.status === "running") throw badRequest("This run is still in progress");
  const targets = new Set<RunStep["key"]>(opts.steps?.length ? opts.steps : run.steps.filter((s) => s.status === "failed" || s.status === "cancelled").map((s) => s.key));
  // Include dependents of retried steps.
  let grew = true;
  while (grew) {
    grew = false;
    for (const [step, deps] of Object.entries(DEPENDS) as [RunStep["key"], RunStep["key"][]][]) {
      if (!targets.has(step) && deps.some((d) => targets.has(d))) {
        targets.add(step);
        grew = true;
      }
    }
  }
  const steps = run.steps.map((s) => (targets.has(s.key) ? { ...s, status: "queued" as TaskStatus, error: null, startedAt: null, finishedAt: null } : s));
  getDb().update(schema.runs).set({ steps, status: "running", cancelRequested: false, nextAction: null, updatedAt: nowIso() }).where(eq(schema.runs.id, runId)).run();
  void executeRun(userId, runId).catch((e) => console.error("[careeros] retry failed unexpectedly:", errorText(e)));
  return loadRun(runId);
}
