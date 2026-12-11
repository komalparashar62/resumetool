import { route, body } from "@/lib/api";
import { schema } from "@/lib/db";
import { getOwned } from "@/lib/services/ownership";
import { SavedSearchPatchSchema } from "@/lib/discover/schemas";
import { deleteSavedSearch, updateSavedSearch } from "@/lib/services/discover";

export const GET = route<{ id: string }>(async ({ user, params }) => ({ search: getOwned(schema.savedSearches, params.id, user.id, "Saved search") }));

export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, SavedSearchPatchSchema);
  return { search: updateSavedSearch(user.id, params.id, input) };
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  deleteSavedSearch(user.id, params.id);
  return { ok: true };
});
