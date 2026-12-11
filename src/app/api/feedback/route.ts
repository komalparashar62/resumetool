import { route, body, query } from "@/lib/api";
import { FeedbackBody } from "./schema";
import { createFeedback, listFeedback } from "@/lib/services/feedback";
import { getOwned } from "@/lib/services/ownership";
import { schema } from "@/lib/db";


export const GET = route(async ({ user, req }) => {
  const jobId = query(req).get("jobId");
  if (jobId) getOwned(schema.jobs, jobId, user.id, "Job");
  return { feedback: listFeedback(user.id, { jobId }) };
});

export const POST = route(async ({ user, req }) => {
  const input = await body(req, FeedbackBody);
  return { feedback: createFeedback(user.id, input) };
});
