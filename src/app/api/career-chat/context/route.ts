import { route } from "@/lib/api";
import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getAIStatus } from "@/lib/ai/provider";

/** What the assistant can see: counts of approved facts and the saved jobs a conversation can be scoped to. */
export const GET = route(async ({ user }) => {
  const db = getDb();
  const approved = <T extends { userId: any; status: any }>(t: T) => and(eq(t.userId, user.id), eq(t.status, "approved"));
  const jobs = db
    .select({ id: schema.jobs.id, title: schema.jobs.title, companyName: schema.jobs.companyName })
    .from(schema.jobs)
    .where(and(eq(schema.jobs.userId, user.id), isNull(schema.jobs.archivedAt)))
    .orderBy(desc(schema.jobs.updatedAt))
    .all();
  return {
    jobs,
    approvedEvidence: db.select({ id: schema.evidence.id }).from(schema.evidence).where(approved(schema.evidence)).all().length,
    approvedStories: db.select({ id: schema.stories.id }).from(schema.stories).where(approved(schema.stories)).all().length,
    feedback: db.select({ id: schema.interviewFeedback.id }).from(schema.interviewFeedback).where(eq(schema.interviewFeedback.userId, user.id)).all().length,
    ai: getAIStatus(user.id),
  };
});
