import { route, query } from "@/lib/api";
import { filtersFromQuery, getAnalytics } from "@/lib/services/tracker";

/** Application analytics for the given filters (from, to, role, location, channel, resumeVersionId, company). */
export const GET = route(async ({ user, req }) => getAnalytics(user.id, filtersFromQuery(query(req))));
