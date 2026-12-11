import { route, body, z } from "@/lib/api";
import { draftStory } from "@/lib/services/profile/stories";

const Input = z.object({ evidenceIds: z.array(z.string().min(1).max(64)).min(1).max(10) });

/** AI-draft a STAR story from approved evidence. Saved as a draft; results are never invented. */
export const POST = route(async ({ user, req }) => {
  const { evidenceIds } = await body(req, Input);
  return draftStory(user.id, evidenceIds);
});
