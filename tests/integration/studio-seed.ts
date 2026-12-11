/** Test data builders for the studio package (real rows inserted through Drizzle; no network). */
import { eq } from "drizzle-orm";
import { db, schema } from "../helpers";
import { newId, nowIso, sha256 } from "@/lib/util";

export function seedJob(userId: string, over: Partial<typeof schema.jobs.$inferInsert> = {}, jd = "We are hiring a Product Manager to own onboarding. Must be authorized to work in the US.") {
  const now = nowIso();
  const id = newId();
  const jdId = newId();
  db().insert(schema.jobs).values({ id, userId, title: "Senior Product Manager", companyName: "Acme Robotics", locationText: "Remote", createdAt: now, updatedAt: now, ...over }).run();
  db().insert(schema.jdVersions).values({ id: jdId, userId, jobId: id, version: 1, rawText: jd, contentHash: sha256(jd), createdAt: now }).run();
  db().update(schema.jobs).set({ currentJdVersionId: jdId }).where(eq(schema.jobs.id, id)).run();
  return id;
}

export function seedExperience(userId: string, over: Partial<typeof schema.experiences.$inferInsert> = {}) {
  const now = nowIso();
  const id = newId();
  db().insert(schema.experiences).values({ id, userId, employer: "Globex", title: "Product Manager", startDate: "2020-01", endDate: "2022-12", status: "approved", createdAt: now, updatedAt: now, ...over }).run();
  return id;
}

export function seedProject(userId: string, over: Partial<typeof schema.projects.$inferInsert> = {}) {
  const now = nowIso();
  const id = newId();
  db().insert(schema.projects).values({ id, userId, name: "Project Falcon", businessProblem: "Slow checkout", personalRole: "Lead PM", projectStatus: "design", status: "approved", createdAt: now, updatedAt: now, ...over }).run();
  return id;
}

export function seedEvidence(userId: string, over: Partial<typeof schema.evidence.$inferInsert> = {}) {
  const now = nowIso();
  const id = newId();
  db().insert(schema.evidence).values({ id, userId, claim: "Led discovery interviews with 20 merchants", status: "approved", createdAt: now, updatedAt: now, ...over }).run();
  return id;
}
