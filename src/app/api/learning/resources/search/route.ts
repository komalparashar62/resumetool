import { route, body, z } from "@/lib/api";
import { listResources, searchResources } from "@/lib/services/learning";

const Body = z.object({ skill: z.string().trim().min(1).max(200) });

/** Find resources via the configured web search provider; each result is recorded as a source. */
export const POST = route(async ({ user, req }) => {
  const { skill } = await body(req, Body);
  const r = await searchResources(user.id, skill);
  return { ...r, resources: listResources(user.id) };
});
