import { route, body, z } from "@/lib/api";
import { addUserResource, listResources } from "@/lib/services/learning";

const Create = z.object({
  skill: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(300),
  url: z.string().trim().url().max(2000).nullable().optional().or(z.literal("").transform(() => null)),
  notes: z.string().max(2000).nullable().optional(),
});

export const GET = route(async ({ user }) => ({ resources: listResources(user.id) }));

/** Add a user-provided resource (labelled as user-provided, not verified by retrieval). */
export const POST = route(async ({ user, req }) => {
  const input = await body(req, Create);
  return { resource: addUserResource(user.id, input) };
});
