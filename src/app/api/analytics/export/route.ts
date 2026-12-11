import { route, query } from "@/lib/api";
import { filtersFromQuery, getAnalytics } from "@/lib/services/tracker";
import { attemptsCsv, metricsCsv } from "@/lib/analytics/metrics";

/** CSV export of the filtered metrics (default) or of per-attempt facts (?kind=attempts). */
export const GET = route(async ({ user, req }) => {
  const q = query(req);
  const { result } = getAnalytics(user.id, filtersFromQuery(q));
  const kind = q.get("kind") === "attempts" ? "attempts" : "metrics";
  const csv = kind === "attempts" ? attemptsCsv(result) : metricsCsv(result);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="careeros_analytics_${kind}_${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
});
