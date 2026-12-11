import { route, body, z } from "@/lib/api";
import { deleteManualTask, updateTask } from "@/lib/services/interview";
import { DateOnly } from "@/lib/research/schemas";

const Patch = z.object({
  completed: z.boolean().optional(),
  title: z.string().max(300).optional(),
  description: z.string().max(2000).nullable().optional(),
  dueDate: DateOnly.nullable().optional(),
  dayIndex: z.number().int().min(0).max(60).nullable().optional(),
});

export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Patch);
  return { task: updateTask(user.id, params.id, input) };
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  deleteManualTask(user.id, params.id);
  return { ok: true };
});
