import { route, body, z } from "@/lib/api";
import { addManualTask } from "@/lib/services/interview";
import { DateOnly } from "@/lib/research/schemas";

const Task = z.object({
  title: z.string().trim().min(1).max(300),
  description: z.string().max(2000).nullable().optional(),
  dueDate: DateOnly.nullable().optional(),
  dayIndex: z.number().int().min(0).max(60).nullable().optional(),
  category: z.enum(["company_research", "story_review", "case", "metrics", "practice", "readiness", "other"]).nullable().optional(),
});

export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Task);
  return { task: addManualTask(user.id, params.id, input) };
});
