import { route, body, z } from "@/lib/api";
import { createTask, listTasks } from "@/lib/services/learning";

const Create = z.object({
  type: z.enum(["goal", "milestone", "lesson", "exercise", "resource"]),
  title: z.string().trim().min(1).max(300),
  skill: z.string().trim().max(200).nullable().optional(),
  goal: z.string().trim().max(1000).nullable().optional(),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
});

export const GET = route(async ({ user }) => ({ tasks: listTasks(user.id) }));

export const POST = route(async ({ user, req }) => {
  const input = await body(req, Create);
  return { task: createTask(user.id, input) };
});
