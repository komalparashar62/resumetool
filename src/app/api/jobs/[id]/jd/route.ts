import { route, body, z } from "@/lib/api";
import { addJdVersion, listJdVersions } from "@/lib/services/jobs";

export const GET = route<{ id: string }>(async ({ user, params }) => ({ versions: listJdVersions(user.id, params.id) }));

const Post = z.object({ text: z.string().max(100_000).nullable().optional(), url: z.string().max(2000).nullable().optional() });

/** Add a new immutable JD version (marks analysis and dependent drafts stale). */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Post);
  return { jdVersion: await addJdVersion(user.id, params.id, input) };
});
