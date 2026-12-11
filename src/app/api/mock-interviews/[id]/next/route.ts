import { route, z } from "@/lib/api";
import { nextQuestion } from "@/lib/services/mock";

const Next = z.object({ question: z.string().max(2000).nullable().optional() });

/** Ask the next question (AI) or add your own question (manual path, body.question). */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const raw = await req.json().catch(() => ({}));
  const input = Next.parse(raw ?? {});
  return nextQuestion(user.id, params.id, input);
});
