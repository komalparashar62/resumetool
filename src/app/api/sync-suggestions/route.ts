import { route, query } from "@/lib/api";
import { listSuggestions } from "@/lib/services/integrations/suggestions";

/** Sync suggestions (default: pending). Query: status=pending|accepted|dismissed|all. */
export const GET = route(async ({ user, req }) => {
  const s = query(req).get("status") ?? "pending";
  return { suggestions: listSuggestions(user.id, s === "all" ? null : s) };
});
