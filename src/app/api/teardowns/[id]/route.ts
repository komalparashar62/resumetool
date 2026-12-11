import { route, body, z } from "@/lib/api";
import { deleteTeardown, teardownView, updateTeardown } from "@/lib/services/teardown";

export const GET = route<{ id: string }>(async ({ user, params }) => teardownView(user.id, params.id));

const Patch = z.object({
  title: z.string().max(300).optional(),
  sections: z.array(z.object({ key: z.string().max(60), content: z.string().max(30000), isHypothetical: z.boolean().optional() })).max(20).optional(),
});

export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Patch);
  updateTeardown(user.id, params.id, input);
  return teardownView(user.id, params.id);
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  deleteTeardown(user.id, params.id);
  return { ok: true };
});
