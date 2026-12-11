import { route, body, z } from "@/lib/api";
import { deleteUserQuestion, updateQuestion } from "@/lib/services/interview";
import { QUESTION_CATEGORY_KEYS } from "@/lib/interview/categories";

const Patch = z.object({
  userAnswer: z.string().max(20000).nullable().optional(),
  answerOutline: z.string().max(20000).nullable().optional(),
  question: z.string().max(1000).optional(),
  intent: z.string().max(1000).nullable().optional(),
  category: z
    .string()
    .refine((c) => QUESTION_CATEGORY_KEYS.includes(c), "Unknown category")
    .optional(),
  followups: z.array(z.string().max(1000)).max(30).optional(),
  gaps: z.array(z.string().max(1000)).max(30).optional(),
});

export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Patch);
  return { question: updateQuestion(user.id, params.id, input) };
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  deleteUserQuestion(user.id, params.id);
  return { ok: true };
});
