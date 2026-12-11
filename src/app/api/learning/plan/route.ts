import { route, body, z } from "@/lib/api";
import { generateLearningPlan } from "@/lib/services/learning";

const Body = z.object({
  skills: z.array(z.string().min(1).max(200)).min(1).max(5),
  jobIds: z.array(z.string().min(1)).max(500).nullable().optional(),
  categories: z.array(z.string().min(1).max(40)).max(20).nullable().optional(),
});

/** Generate lessons, exercises, quizzes and a progression roadmap for chosen skill gaps (stored as learning tasks). */
export const POST = route(async ({ user, req }) => {
  const input = await body(req, Body);
  return generateLearningPlan(user.id, input);
});
