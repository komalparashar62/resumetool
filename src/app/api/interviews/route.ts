import { route, body, query } from "@/lib/api";
import { createInterview, listInterviews } from "@/lib/services/tracker";
import { InterviewCreateBody } from "@/lib/services/tracker/schemas";

export const GET = route(async ({ user, req }) => ({ interviews: listInterviews(user.id, { jobId: query(req).get("jobId") }) }));

/** Create an interview round. Times are stored as UTC plus the original IANA time zone. */
export const POST = route(async ({ user, req }) => {
  const input = await body(req, InterviewCreateBody);
  return { interview: createInterview(user.id, { ...input, scheduledLocal: input.scheduledLocal || null }) };
});
