import { and, desc, eq, gte } from "drizzle-orm";
import { route } from "@/lib/api";
import { getDb, schema } from "@/lib/db";

/** AI usage and recent task history (cost estimates are approximate list prices). */
export const GET = route(async ({ user }) => {
  const db = getDb();
  const since30 = new Date(Date.now() - 30 * 86400_000).toISOString();
  const since1 = new Date(Date.now() - 86400_000).toISOString();
  const rows = db.select().from(schema.aiJobs).where(and(eq(schema.aiJobs.userId, user.id), gte(schema.aiJobs.createdAt, since30))).orderBy(desc(schema.aiJobs.createdAt)).all();
  const sum = (rs: typeof rows) => ({ calls: rs.length, failed: rs.filter((r) => r.status === "failed").length, costUsd: Math.round(rs.reduce((s, r) => s + (r.costUsd ?? 0), 0) * 10000) / 10000, inputTokens: rs.reduce((s, r) => s + (r.inputTokens ?? 0), 0), outputTokens: rs.reduce((s, r) => s + (r.outputTokens ?? 0), 0) });
  return {
    last24h: sum(rows.filter((r) => r.createdAt >= since1)),
    last30d: sum(rows),
    recent: rows.slice(0, 50).map((r) => ({ id: r.id, workflow: r.workflow, status: r.status, provider: r.provider, model: r.model, promptVersion: r.promptVersion, costUsd: r.costUsd, error: r.error, createdAt: r.createdAt, attempts: r.attempts })),
  };
});
