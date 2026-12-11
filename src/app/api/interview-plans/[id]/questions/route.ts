import { route, body, z } from "@/lib/api";
import { addQuestion } from "@/lib/services/interview";
import { QUESTION_CATEGORY_KEYS } from "@/lib/interview/categories";

const Add = z.object({
  question: z.string().trim().min(1).max(1000),
  category: z.string().refine((c) => QUESTION_CATEGORY_KEYS.includes(c), "Unknown category"),
  intent: z.string().max(1000).nullable().optional(),
  isHypothetical: z.boolean().optional(),
});

/** Add your own question to a plan (manual path; works without AI). */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Add);
  return { question: addQuestion(user.id, params.id, input) };
});
