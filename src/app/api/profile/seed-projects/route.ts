import { route, body, z } from "@/lib/api";
import { seedSuggestedProjects } from "@/lib/services/profile";
import { SUGGESTED_PROJECT_NAMES } from "@/lib/services/profile/pure";

const Input = z.object({ names: z.array(z.string()).max(10).optional() });

/** Optional: create draft projects with suggested names only (no status/dates assumed). */
export const POST = route(async ({ user, req }) => {
  const { names } = await body(req, Input);
  return seedSuggestedProjects(user.id, names ?? SUGGESTED_PROJECT_NAMES);
});
