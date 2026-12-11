import { route, body, z } from "@/lib/api";
import { markViewed } from "@/lib/services/discover";

const Body = z.object({ ids: z.array(z.string().min(1)).max(1000) });

/** Clear the "new" flag for results the user has seen. */
export const POST = route(async ({ user, req }) => {
  const { ids } = await body(req, Body);
  return { updated: markViewed(user.id, ids) };
});
