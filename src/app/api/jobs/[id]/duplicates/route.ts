import { route, body, z } from "@/lib/api";
import { findJobDuplicates, resolveDuplicate } from "@/lib/services/jobs";

export const GET = route<{ id: string }>(async ({ user, params }) => ({ duplicates: findJobDuplicates(user.id, params.id) }));

const Post = z.object({ action: z.enum(["keep", "merge"]), targetJobId: z.string().min(1) });

/** Keep as a distinct role, or merge into an existing job (archives this job; never deletes). */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Post);
  return resolveDuplicate(user.id, params.id, input);
});
