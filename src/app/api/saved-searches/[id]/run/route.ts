import { route } from "@/lib/api";
import { runSavedSearch } from "@/lib/services/discover";

/** Run a saved search now (manual trigger). Partial source failures are reported, not fatal. */
export const POST = route<{ id: string }>(async ({ user, params }) => runSavedSearch(user.id, params.id, { trigger: "manual" }));
