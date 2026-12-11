import { route, body, query } from "@/lib/api";
import { SearchInputSchema } from "@/lib/discover/schemas";
import { listDiscovered, runDiscovery } from "@/lib/services/discover";
import { audit } from "@/lib/audit";

/** List discovered jobs (newest first). Query: savedSearchId, status, onlyNew=1, includeDismissed=1. */
export const GET = route(async ({ user, req }) => {
  const q = query(req);
  const jobs = listDiscovered(user.id, { savedSearchId: q.get("savedSearchId"), status: q.get("status"), onlyNew: q.get("onlyNew") === "1", includeDismissed: q.get("includeDismissed") === "1" });
  return { jobs };
});

/** Run an ad-hoc search across the selected sources; results are filtered, deduplicated and stored. */
export const POST = route(async ({ user, req }) => {
  const input = await body(req, SearchInputSchema);
  const r = await runDiscovery(user.id, input);
  audit(user.id, "discover.search", "discovered_job", null, { sources: input.sources, inserted: r.inserted, errors: r.errors.length });
  return r;
});
