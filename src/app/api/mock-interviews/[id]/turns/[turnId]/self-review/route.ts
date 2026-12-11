import { route, body, z } from "@/lib/api";
import { selfReview } from "@/lib/services/mock";
import { RUBRIC_DIMENSIONS } from "@/lib/mock/rubric";

const SR = z.object({
  rubric: z.array(z.object({ dimension: z.enum(RUBRIC_DIMENSIONS), score: z.number().int().min(1).max(5), reason: z.string().min(1).max(2000), improvement: z.string().min(1).max(2000) })).length(6),
  note: z.string().max(2000).nullable().optional(),
});

/** Manual path: score your own answer against the rubric. */
export const POST = route<{ id: string; turnId: string }>(async ({ user, params, req }) => {
  const input = await body(req, SR);
  return selfReview(user.id, params.id, params.turnId, input);
});
