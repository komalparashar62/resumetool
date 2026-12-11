import { route, body, z } from "@/lib/api";
import { retryRun } from "@/lib/services/orchestrator";

const STEP = z.enum(["extract", "match", "resume", "claim_review", "recruiter_review", "research", "interview_prep", "tracker"]);
const Input = z.object({ steps: z.array(STEP).max(8).nullable().optional() });

export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Input);
  return { run: retryRun(user.id, params.id, { steps: input.steps ?? undefined }) };
});
