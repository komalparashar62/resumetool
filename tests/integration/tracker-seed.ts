/** Test-only seeding helpers for tracker/analytics/offers tests (other packages own the real creation routes). */
import { db, schema } from "../helpers";
import { eq } from "drizzle-orm";
import { newId, nowIso } from "@/lib/util";

export function seedJob(userId: string, over: Partial<typeof schema.jobs.$inferInsert> = {}) {
  const now = nowIso();
  const id = newId();
  const jdId = newId();
  db()
    .insert(schema.jobs)
    .values({ id, userId, title: "Senior Product Manager", companyName: "Acme Analytics", locationText: "Berlin, Germany", status: "saved", createdAt: now, updatedAt: now, ...over })
    .run();
  db().insert(schema.jdVersions).values({ id: jdId, userId, jobId: id, version: 1, rawText: "We need a PM with SQL.", contentHash: `h-${id}`, createdAt: now }).run();
  db().update(schema.jobs).set({ currentJdVersionId: jdId }).where(eq(schema.jobs.id, id)).run();
  return { jobId: id, jdVersionId: jdId };
}

export function seedAnalysis(userId: string, jobId: string, jdVersionId: string, over: Partial<typeof schema.analysisVersions.$inferInsert> = {}) {
  const id = newId();
  db()
    .insert(schema.analysisVersions)
    .values({
      id,
      userId,
      jobId,
      jdVersionId,
      version: 1,
      fitScore: 72,
      assessmentCoverage: 0.8,
      keywordCoverage: { percent: 65, matched: 13, total: 20, mandatory: { matched: 8, total: 10 }, preferred: { matched: 5, total: 10 }, terms: [], resumeVersionId: null },
      eligibility: [{ requirementId: null, condition: "EU work authorisation", type: "work_authorisation", state: "meets", nonNegotiable: true, evidenceIds: [], explanation: "User-stated" }],
      recommendation: "apply",
      recommendationReason: "Strong match on core requirements",
      createdAt: nowIso(),
      ...over,
    })
    .run();
  return id;
}

export function seedResumeExport(userId: string, jobId: string | null, name = "PM resume") {
  const now = nowIso();
  const rvId = newId();
  db()
    .insert(schema.resumeVersions)
    .values({ id: rvId, userId, jobId, version: 1, name, status: "ready", content: { contact: { name: "Test", email: null, phone: null, location: null, links: [] }, sections: [] }, createdAt: now, updatedAt: now })
    .run();
  const exId = newId();
  db()
    .insert(schema.resumeExports)
    .values({ id: exId, userId, resumeVersionId: rvId, format: "pdf", filename: "resume.pdf", filePath: `${userId}/resume.pdf`, fileHash: "abc123", size: 1234, createdAt: now })
    .run();
  return { resumeVersionId: rvId, exportId: exId };
}
