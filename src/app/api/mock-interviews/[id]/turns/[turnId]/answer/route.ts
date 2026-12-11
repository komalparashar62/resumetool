import { route, body, z } from "@/lib/api";
import { submitAnswer } from "@/lib/services/mock";

const Answer = z.object({ answer: z.string().min(1).max(20000), evaluate: z.boolean().optional() });

/** Saves the answer first, then evaluates. If evaluation fails, the answer is kept and evaluationError is returned. */
export const POST = route<{ id: string; turnId: string }>(async ({ user, params, req }) => {
  const input = await body(req, Answer);
  return submitAnswer(user.id, params.id, params.turnId, input);
});
