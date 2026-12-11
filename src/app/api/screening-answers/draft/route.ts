import { route, body, z } from "@/lib/api";
import { draftAnswer } from "@/lib/services/screening";

const D = z.object({ question: z.string().min(1).max(2000), jobId: z.string().nullable().optional(), maxChars: z.number().int().min(0).max(20000).nullable().optional() });

/** AI draft from approved evidence (screening_answer). Returned for review; not saved until you save it. */
export const POST = route(async ({ user, req }) => {
  const input = await body(req, D);
  return draftAnswer(user.id, input);
});
