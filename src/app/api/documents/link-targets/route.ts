import { route } from "@/lib/api";
import { and, desc, eq, isNull, ne } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

/** Jobs and evidence the user can link a document to (own records only). */
export const GET = route(async ({ user }) => {
  const db = getDb();
  return {
    jobs: db.select({ id: schema.jobs.id, title: schema.jobs.title, companyName: schema.jobs.companyName }).from(schema.jobs).where(and(eq(schema.jobs.userId, user.id), isNull(schema.jobs.archivedAt))).orderBy(desc(schema.jobs.updatedAt)).all(),
    evidence: db.select({ id: schema.evidence.id, claim: schema.evidence.claim, status: schema.evidence.status }).from(schema.evidence).where(and(eq(schema.evidence.userId, user.id), ne(schema.evidence.status, "archived"))).orderBy(desc(schema.evidence.updatedAt)).all(),
  };
});
