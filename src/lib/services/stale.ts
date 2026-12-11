import "server-only";
import { and, eq, like, ne, or, type SQL } from "drizzle-orm";
import { getDb, schema } from "../db";

function containsAny(col: any, ids: string[]): SQL | undefined {
  if (!ids.length) return undefined;
  return or(...ids.map((id) => like(col, `%"${id}"%`)));
}

/**
 * Called when approved career facts change (create/approve/edit/delete evidence or profile records).
 * - All job analyses become stale (matching may change).
 * - Drafts that cite the changed evidence become stale. Submitted resume snapshots are never touched.
 * Nothing is deleted: refresh is always an explicit user action.
 */
export function markProfileChanged(userId: string, changedEvidenceIds: string[] = []) {
  const db = getDb();
  db.update(schema.analysisVersions).set({ stale: true }).where(eq(schema.analysisVersions.userId, userId)).run();
  if (!changedEvidenceIds.length) return;
  const resumeCond = containsAny(schema.resumeVersions.evidenceIds, changedEvidenceIds);
  if (resumeCond) db.update(schema.resumeVersions).set({ stale: true }).where(and(eq(schema.resumeVersions.userId, userId), ne(schema.resumeVersions.status, "submitted"), resumeCond)).run();
  const outCond = containsAny(schema.outreachDrafts.evidenceIds, changedEvidenceIds);
  if (outCond) db.update(schema.outreachDrafts).set({ stale: true }).where(and(eq(schema.outreachDrafts.userId, userId), ne(schema.outreachDrafts.status, "sent"), outCond)).run();
  const storyCond = containsAny(schema.stories.evidenceIds, changedEvidenceIds);
  if (storyCond) db.update(schema.stories).set({ stale: true }).where(and(eq(schema.stories.userId, userId), storyCond)).run();
  const artCond = containsAny(schema.artifacts.sections, changedEvidenceIds);
  if (artCond) db.update(schema.artifacts).set({ stale: true }).where(and(eq(schema.artifacts.userId, userId), artCond)).run();
  const qCond = containsAny(schema.interviewQuestions.evidenceIds, changedEvidenceIds);
  if (qCond) {
    const planIds = db
      .select({ planId: schema.interviewQuestions.planId })
      .from(schema.interviewQuestions)
      .where(and(eq(schema.interviewQuestions.userId, userId), qCond))
      .all()
      .map((r) => r.planId)
      .filter((x): x is string => !!x);
    for (const pid of new Set(planIds)) db.update(schema.interviewPlans).set({ stale: true }).where(eq(schema.interviewPlans.id, pid)).run();
  }
}

/** Called when a job's JD or confirmed location changes: dependent outputs become stale (never deleted). */
export function markJobChanged(userId: string, jobId: string) {
  const db = getDb();
  const w = <T extends { userId: any; jobId: any }>(t: T) => and(eq(t.userId, userId), eq(t.jobId, jobId));
  db.update(schema.analysisVersions).set({ stale: true }).where(w(schema.analysisVersions)).run();
  db.update(schema.resumeVersions).set({ stale: true }).where(and(w(schema.resumeVersions), ne(schema.resumeVersions.status, "submitted"))).run();
  db.update(schema.interviewPlans).set({ stale: true }).where(w(schema.interviewPlans)).run();
  db.update(schema.outreachDrafts).set({ stale: true }).where(and(w(schema.outreachDrafts), ne(schema.outreachDrafts.status, "sent"))).run();
  db.update(schema.artifacts).set({ stale: true }).where(w(schema.artifacts)).run();
}
