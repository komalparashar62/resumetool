import { route, body, z } from "@/lib/api";
import { deleteThread, getThread, updateThread } from "@/lib/services/chat";

export const GET = route<{ id: string }>(async ({ user, params }) => getThread(user.id, params.id));

const Patch = z.object({ title: z.string().trim().min(1).max(200).optional(), jobId: z.string().min(1).nullable().optional() });

export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Patch);
  return { thread: updateThread(user.id, params.id, input) };
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  deleteThread(user.id, params.id);
  return { ok: true };
});
