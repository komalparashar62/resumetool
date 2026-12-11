import { route } from "@/lib/api";
import { syncGmail } from "@/lib/services/integrations/google";
import { listSuggestions } from "@/lib/services/integrations/suggestions";

/** User-triggered Gmail sync: metadata only, creates pending suggestions; never changes statuses. */
export const POST = route(async ({ user }) => {
  const result = await syncGmail(user.id, { trigger: "manual" });
  return { result, suggestions: listSuggestions(user.id) };
});
