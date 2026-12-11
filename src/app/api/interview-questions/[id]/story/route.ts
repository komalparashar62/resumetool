import { route, body, z } from "@/lib/api";
import { saveQuestionAsStory } from "@/lib/services/interview";

const Star = z.object({
  title: z.string().max(300).nullable().optional(),
  situation: z.string().max(5000).nullable().optional(),
  task: z.string().max(5000).nullable().optional(),
  action: z.string().max(10000).nullable().optional(),
  result: z.string().max(5000).nullable().optional(),
});

/** Save as a DRAFT STAR story (review and approve it in the story bank before it is used as a fact). */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Star);
  return { story: saveQuestionAsStory(user.id, params.id, input) };
});
