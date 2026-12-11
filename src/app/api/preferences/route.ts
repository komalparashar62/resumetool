import { route, body } from "@/lib/api";
import { readPreferences, updatePreferences } from "@/lib/services/profile/preferences";
import { PreferencesInput } from "@/lib/services/profile/schemas";

export const GET = route(async ({ user }) => ({ preferences: readPreferences(user.id) }));

/** Update career preferences. Fields omitted are unchanged; null clears (unknown). Nothing is inferred. */
export const PUT = route(async ({ user, req }) => {
  const input = await body(req, PreferencesInput.partial());
  return { preferences: updatePreferences(user.id, input as Record<string, unknown>) };
});
export const PATCH = PUT;
