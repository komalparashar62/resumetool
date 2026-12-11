import { route, body } from "@/lib/api";
import { listSavedFilters, saveFilter } from "@/lib/services/tracker";
import { SavedFilterBody } from "@/lib/services/tracker/schemas";

export const GET = route(async ({ user }) => ({ filters: listSavedFilters(user.id) }));

export const POST = route(async ({ user, req }) => {
  const input = await body(req, SavedFilterBody);
  return { filter: saveFilter(user.id, input.name, input.filters) };
});
