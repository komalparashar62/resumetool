import { route, body, z } from "@/lib/api";
import { saveFollowupAnswer } from "@/lib/services/mock";

const F = z.object({ answer: z.string().min(1).max(20000) });
export const POST = route<{ id: string; turnId: string }>(async ({ user, params, req }) => {
  const input = await body(req, F);
  return saveFollowupAnswer(user.id, params.id, params.turnId, input.answer);
});
