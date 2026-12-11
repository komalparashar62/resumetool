import { route, body } from "@/lib/api";
import { createAttempt, listPipeline } from "@/lib/services/tracker";
import { CreateAttemptBody } from "@/lib/services/tracker/schemas";

/** Pipeline rows (one per job, with primary application summary) for the tracker board and list. */
export const GET = route(async ({ user }) => ({ rows: listPipeline(user.id) }));

/** Create an additional application attempt for a job (attemptNo + 1, not primary). */
export const POST = route(async ({ user, req }) => {
  const input = await body(req, CreateAttemptBody);
  return { application: createAttempt(user.id, input) };
});
