import { route, body, z } from "@/lib/api";
import { deleteTask, updateTask } from "@/lib/services/learning";

const Patch = z.object({
  status: z.enum(["todo", "in_progress", "done"]).optional(),
  title: z.string().trim().min(1).max(300).optional(),
  skill: z.string().trim().min(1).max(200).optional(),
  goal: z.string().trim().max(1000).nullable().optional(),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
});

/** Update progress (completion never creates evidence or professional experience). */
export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Patch);
  return { task: updateTask(user.id, params.id, input) };
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  deleteTask(user.id, params.id);
  return { ok: true };
});
