import { route, body, z } from "@/lib/api";
import { answerQuestion } from "@/lib/services/profile/mining";

const Input = z.object({ state: z.enum(["answered", "unknown", "not_measured", "skipped"]), answer: z.string().max(5000).nullable().optional() });

/** Answer (free text / Unknown / Not measured / Skip). Returns guarded phrasing and the gap type. */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Input);
  return answerQuestion(user.id, params.id, input);
});
