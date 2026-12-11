import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import type { JobStatus } from "../db/schema";
import { newId, nowIso } from "../util";
import { badRequest } from "../errors";
import { getOwned } from "./ownership";

export const JOB_STATUSES: JobStatus[] = ["saved", "analysed", "preparing", "ready", "applied", "screening", "interviewing", "offer", "rejected", "withdrawn", "accepted", "closed"];
export const TERMINAL_STATUSES: JobStatus[] = ["rejected", "withdrawn", "accepted", "closed"];
const ORDER: Record<string, number> = Object.fromEntries(JOB_STATUSES.map((s, i) => [s, i]));

/** Get (or lazily create) the primary application record for a job. */
export function ensurePrimaryApplication(userId: string, jobId: string) {
  const db = getDb();
  const job = getOwned(schema.jobs, jobId, userId, "Job");
  let app = db
    .select()
    .from(schema.applications)
    .where(and(eq(schema.applications.userId, userId), eq(schema.applications.jobId, jobId), eq(schema.applications.isPrimary, true)))
    .get();
  if (!app) {
    const now = nowIso();
    const id = newId();
    db.insert(schema.applications).values({ id, userId, jobId, attemptNo: 1, isPrimary: true, status: job.status, jdVersionId: job.currentJdVersionId, createdAt: now, updatedAt: now }).run();
    db.insert(schema.applicationEvents).values({ id: newId(), userId, applicationId: id, jobId, type: "status_change", fromStatus: null, toStatus: job.status, occurredAt: now, payload: { note: "Application record created" }, createdAt: now }).run();
    app = db.select().from(schema.applications).where(eq(schema.applications.id, id)).get()!;
  }
  return app;
}

/**
 * Set a job's tracker status with a timestamped history event. Transitions are flexible (manual jumps allowed).
 * Reopening a terminal status requires a reason. "applied" must only be set after explicit user confirmation
 * (callers in the tracker handle the submitted artifact/channel details).
 */
export function setJobStatus(userId: string, jobId: string, to: JobStatus, opts: { reason?: string | null; occurredAt?: string | null; timezone?: string | null; payload?: Record<string, unknown>; applicationId?: string | null } = {}) {
  if (!JOB_STATUSES.includes(to)) throw badRequest(`Unknown status ${to}`);
  const db = getDb();
  const job = getOwned(schema.jobs, jobId, userId, "Job");
  const from = job.status as JobStatus;
  if (from === to) return job;
  const reopening = TERMINAL_STATUSES.includes(from) && !TERMINAL_STATUSES.includes(to);
  if (reopening && !opts.reason?.trim()) throw badRequest("A reason is required to reopen a closed application");
  const app = opts.applicationId ? getOwned(schema.applications, opts.applicationId, userId, "Application") : ensurePrimaryApplication(userId, jobId);
  const now = nowIso();
  db.update(schema.jobs).set({ status: to, statusChangedAt: now, updatedAt: now }).where(eq(schema.jobs.id, jobId)).run();
  db.update(schema.applications).set({ status: to, updatedAt: now }).where(eq(schema.applications.id, app.id)).run();
  db.insert(schema.applicationEvents)
    .values({ id: newId(), userId, applicationId: app.id, jobId, type: reopening ? "reopen" : "status_change", fromStatus: from, toStatus: to, occurredAt: opts.occurredAt ?? now, timezone: opts.timezone ?? null, reason: opts.reason ?? null, payload: opts.payload ?? {}, createdAt: now })
    .run();
  return { ...job, status: to };
}

/** Automatic forward-only progress (saved → analysed → preparing). Never sets ready/applied or later. */
export function autoAdvanceJobStatus(userId: string, jobId: string, to: "analysed" | "preparing") {
  const job = getOwned(schema.jobs, jobId, userId, "Job");
  if (ORDER[job.status] < ORDER[to]) setJobStatus(userId, jobId, to, { payload: { automatic: true } });
}

/** Update one of the per-job task status columns (analysis/resume/research/prep). */
export function setJobTaskStatus(userId: string, jobId: string, column: "analysisStatus" | "resumeStatus" | "researchStatus" | "prepStatus", status: string) {
  getDb()
    .update(schema.jobs)
    .set({ [column]: status, updatedAt: nowIso() })
    .where(and(eq(schema.jobs.id, jobId), eq(schema.jobs.userId, userId)))
    .run();
}
