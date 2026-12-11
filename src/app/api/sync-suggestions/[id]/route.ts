import { route, body } from "@/lib/api";
import { decideSuggestion, SuggestionDecisionSchema } from "@/lib/services/integrations/suggestions";

/** Dismiss, or accept with an explicit user-chosen action (set status / add timeline note / acknowledge). */
export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, SuggestionDecisionSchema);
  return { suggestion: decideSuggestion(user.id, params.id, input) };
});
