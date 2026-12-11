import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "../../db";
import { getOwned } from "../ownership";

/** Job + current JD text for prompts (JD is untrusted data). */
export function loadJobForPrompt(userId: string, jobId: string) {
  const job = getOwned(schema.jobs, jobId, userId, "Job");
  const db = getDb();
  const jd = job.currentJdVersionId
    ? db.select().from(schema.jdVersions).where(and(eq(schema.jdVersions.id, job.currentJdVersionId), eq(schema.jdVersions.userId, userId))).get()
    : db.select().from(schema.jdVersions).where(and(eq(schema.jdVersions.jobId, jobId), eq(schema.jdVersions.userId, userId))).orderBy(desc(schema.jdVersions.version)).get();
  return { job, jdText: jd?.rawText ?? "" };
}

/** Latest interview plan for a job (for transferring practice / feedback tasks). */
export function latestPlanId(userId: string, jobId: string | null | undefined): string | null {
  if (!jobId) return null;
  const p = getDb()
    .select({ id: schema.interviewPlans.id })
    .from(schema.interviewPlans)
    .where(and(eq(schema.interviewPlans.userId, userId), eq(schema.interviewPlans.jobId, jobId)))
    .orderBy(desc(schema.interviewPlans.version), desc(schema.interviewPlans.createdAt))
    .get();
  return p?.id ?? null;
}

/** Jobs for selectors (not archived), newest first. */
export function listJobOptions(userId: string) {
  return getDb()
    .select({ id: schema.jobs.id, title: schema.jobs.title, companyName: schema.jobs.companyName, status: schema.jobs.status, archivedAt: schema.jobs.archivedAt })
    .from(schema.jobs)
    .where(eq(schema.jobs.userId, userId))
    .orderBy(desc(schema.jobs.createdAt))
    .all()
    .filter((j) => !j.archivedAt)
    .map(({ archivedAt: _a, ...j }) => j);
}

/** Approved, valid evidence for selectors (id + claim only). */
export function listApprovedEvidenceOptions(userId: string) {
  return getDb()
    .select({ id: schema.evidence.id, claim: schema.evidence.claim, kind: schema.evidence.kind, invalidatedReason: schema.evidence.invalidatedReason })
    .from(schema.evidence)
    .where(and(eq(schema.evidence.userId, userId), eq(schema.evidence.status, "approved")))
    .all()
    .filter((e) => !e.invalidatedReason)
    .map(({ invalidatedReason: _i, ...e }) => e);
}
