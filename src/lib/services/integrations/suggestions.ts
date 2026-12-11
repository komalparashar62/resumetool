import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "../../db";
import { AppError, badRequest } from "../../errors";
import { newId, nowIso } from "../../util";
import { audit } from "../../audit";
import { getOwned } from "../ownership";
import { ensurePrimaryApplication, JOB_STATUSES, setJobStatus } from "../jobStatus";
import type { JobStatus } from "../../db/schema";

export function listSuggestions(userId: string, status: string | null = "pending") {
  const conds = [eq(schema.syncSuggestions.userId, userId)];
  if (status) conds.push(eq(schema.syncSuggestions.status, status));
  return getDb()
    .select({ s: schema.syncSuggestions, jobTitle: schema.jobs.title, companyName: schema.jobs.companyName, jobStatus: schema.jobs.status })
    .from(schema.syncSuggestions)
    .leftJoin(schema.jobs, eq(schema.syncSuggestions.jobId, schema.jobs.id))
    .where(and(...conds))
    .orderBy(desc(schema.syncSuggestions.createdAt))
    .limit(200)
    .all()
    .map((r) => ({ ...r.s, jobTitle: r.jobTitle ?? null, companyName: r.companyName ?? null, jobStatus: r.jobStatus ?? null }));
}

export const SuggestionDecisionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("dismiss") }),
  z.object({
    action: z.literal("accept"),
    /** The user must choose explicitly what happens; there is no default action. */
    apply: z.discriminatedUnion("type", [
      z.object({ type: z.literal("set_status"), jobId: z.string().min(1).optional(), status: z.enum(JOB_STATUSES as [JobStatus, ...JobStatus[]]), reason: z.string().max(500).nullable().optional(), occurredAt: z.string().max(40).nullable().optional() }),
      z.object({ type: z.literal("add_note"), jobId: z.string().min(1).optional(), text: z.string().trim().min(1).max(4000) }),
      z.object({ type: z.literal("acknowledge") }),
    ]),
  }),
]);

/** Apply the user's explicit choice for a sync suggestion. Nothing happens to jobs without it. */
export function decideSuggestion(userId: string, id: string, input: z.infer<typeof SuggestionDecisionSchema>) {
  const s = getOwned(schema.syncSuggestions, id, userId, "Suggestion");
  if (s.status !== "pending") throw new AppError("conflict", `This suggestion was already ${s.status}.`, 409);
  const db = getDb();
  let applied: Record<string, unknown> = { type: input.action === "dismiss" ? "dismiss" : input.apply.type };
  if (input.action === "accept") {
    const a = input.apply;
    if (a.type === "set_status" || a.type === "add_note") {
      const jobId = a.jobId ?? s.jobId;
      if (!jobId) throw badRequest("Choose the saved job this message belongs to.");
      getOwned(schema.jobs, jobId, userId, "Job");
      if (a.type === "set_status") {
        setJobStatus(userId, jobId, a.status, { reason: a.reason ?? null, occurredAt: a.occurredAt ?? null, payload: { via: "sync_suggestion", suggestionId: s.id, provider: s.provider } });
        applied = { type: "set_status", jobId, status: a.status };
      } else {
        const app = ensurePrimaryApplication(userId, jobId);
        const now = nowIso();
        db.insert(schema.applicationEvents)
          .values({ id: newId(), userId, applicationId: app.id, jobId, type: "note", occurredAt: (s.payload?.date as string | undefined) ?? now, payload: { note: a.text, via: "sync_suggestion", suggestionId: s.id, provider: s.provider }, createdAt: now })
          .run();
        applied = { type: "add_note", jobId };
      }
    }
  }
  db.update(schema.syncSuggestions)
    .set({ status: input.action === "dismiss" ? "dismissed" : "accepted", payload: { ...(s.payload ?? {}), decision: applied, decidedAt: nowIso() } })
    .where(eq(schema.syncSuggestions.id, id))
    .run();
  audit(userId, `sync_suggestion.${input.action}`, "sync_suggestion", id, applied);
  return getOwned(schema.syncSuggestions, id, userId, "Suggestion");
}
