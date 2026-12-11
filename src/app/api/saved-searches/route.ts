import { route, body } from "@/lib/api";
import { SavedSearchCreateSchema } from "@/lib/discover/schemas";
import { createSavedSearch, listSavedSearches } from "@/lib/services/discover";
import { getUserSettings } from "@/lib/services/settings";
import { emailAlertsAvailable } from "@/lib/services/integrations/smtp";

export const GET = route(async ({ user }) => {
  const s = getUserSettings(user.id);
  return { searches: listSavedSearches(user.id), schedulerOptIn: s.schedulerOptIn === true, emailAlerts: emailAlertsAvailable(user.id) };
});

export const POST = route(async ({ user, req }) => {
  const input = await body(req, SavedSearchCreateSchema);
  return { search: createSavedSearch(user.id, input) };
});
