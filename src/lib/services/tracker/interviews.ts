import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { getDb, schema } from "../../db";
import { newId, nowIso } from "../../util";
import { badRequest } from "../../errors";
import { audit } from "../../audit";
import { getOwned } from "../ownership";
import { ensurePrimaryApplication } from "../jobStatus";
import { buildIcs } from "../../calendar/ics";
import { formatInZone } from "../../calendar/timezone";
import { changeStatus, getApplication, recordTimelineEvent, resolveInstant } from "./applications";
import { ROUND_TYPE_LABEL } from "./constants";

type Interview = typeof schema.interviews.$inferSelect;

export interface InterviewInput {
  jobId: string;
  applicationId?: string | null;
  roundName: string;
  roundType?: string | null;
  scheduledLocal?: string | null; // wall-clock "YYYY-MM-DDTHH:mm" in `timezone`
  timezone?: string | null; // IANA zone
  durationMinutes?: number | null;
  location?: string | null;
  status?: "scheduled" | "completed" | "cancelled";
  outcome?: string | null;
  notes?: string | null;
  /** Explicit user choice to also move the application to "interviewing". */
  setStatusInterviewing?: boolean;
}

export function listInterviews(userId: string, opts: { jobId?: string | null } = {}) {
  const where = opts.jobId ? and(eq(schema.interviews.userId, userId), eq(schema.interviews.jobId, opts.jobId)) : eq(schema.interviews.userId, userId);
  const rows = getDb().select().from(schema.interviews).where(where).orderBy(asc(schema.interviews.scheduledAt)).all();
  const jobs = new Map(
    getDb()
      .select({ id: schema.jobs.id, title: schema.jobs.title, companyName: schema.jobs.companyName })
      .from(schema.jobs)
      .where(eq(schema.jobs.userId, userId))
      .all()
      .map((j) => [j.id, j]),
  );
  return rows.map((r) => ({ ...r, jobTitle: jobs.get(r.jobId)?.title ?? null, companyName: jobs.get(r.jobId)?.companyName ?? null }));
}

export function getInterview(userId: string, id: string): Interview {
  return getOwned(schema.interviews, id, userId, "Interview");
}

export function createInterview(userId: string, input: InterviewInput) {
  const job = getOwned(schema.jobs, input.jobId, userId, "Job");
  const app = input.applicationId ? getApplication(userId, input.applicationId, job.id) : ensurePrimaryApplication(userId, job.id);
  if (!input.roundName.trim()) throw badRequest("Round name is required");
  const when = resolveInstant(input.scheduledLocal, input.timezone, "interview time");
  const now = nowIso();
  const id = newId();
  getDb()
    .insert(schema.interviews)
    .values({
      id,
      userId,
      applicationId: app.id,
      jobId: job.id,
      roundName: input.roundName.trim(),
      roundType: input.roundType ?? null,
      scheduledAt: when.utc,
      timezone: when.utc ? when.timezone : (input.timezone ?? null),
      durationMinutes: input.durationMinutes ?? null,
      location: input.location?.trim() || null,
      status: input.status ?? "scheduled",
      outcome: input.outcome ?? null,
      notes: input.notes ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  recordTimelineEvent(userId, {
    applicationId: app.id,
    jobId: job.id,
    type: "interview",
    timezone: when.timezone,
    payload: { action: "scheduled", interviewId: id, roundName: input.roundName.trim(), roundType: input.roundType ?? null, scheduledAt: when.utc },
  });
  if (input.setStatusInterviewing) changeStatus(userId, job.id, { status: "interviewing", applicationId: app.id, reason: "Interview scheduled" });
  audit(userId, "tracker.interview_create", "interview", id);
  return getInterview(userId, id);
}

export function updateInterview(userId: string, id: string, patch: Partial<Omit<InterviewInput, "jobId" | "applicationId">>) {
  const iv = getInterview(userId, id);
  const set: Partial<typeof schema.interviews.$inferInsert> = {};
  if (patch.roundName !== undefined) {
    if (!patch.roundName.trim()) throw badRequest("Round name is required");
    set.roundName = patch.roundName.trim();
  }
  if (patch.roundType !== undefined) set.roundType = patch.roundType;
  if (patch.scheduledLocal !== undefined || patch.timezone !== undefined) {
    const tz = patch.timezone !== undefined ? patch.timezone : iv.timezone;
    if (patch.scheduledLocal === null || patch.scheduledLocal === "") {
      set.scheduledAt = null;
      set.timezone = tz ?? null;
    } else if (patch.scheduledLocal !== undefined) {
      const when = resolveInstant(patch.scheduledLocal, tz, "interview time");
      set.scheduledAt = when.utc;
      set.timezone = when.timezone;
    } else {
      set.timezone = tz ?? null; // zone-only change keeps the UTC instant
    }
  }
  if (patch.durationMinutes !== undefined) set.durationMinutes = patch.durationMinutes;
  if (patch.location !== undefined) set.location = patch.location?.trim() || null;
  if (patch.status !== undefined) set.status = patch.status;
  if (patch.outcome !== undefined) set.outcome = patch.outcome;
  if (patch.notes !== undefined) set.notes = patch.notes;
  if (!Object.keys(set).length) return iv;
  set.updatedAt = nowIso();
  getDb().update(schema.interviews).set(set).where(eq(schema.interviews.id, iv.id)).run();
  const changed: Record<string, unknown> = {};
  if (set.status && set.status !== iv.status) changed.status = set.status;
  if (set.outcome !== undefined && set.outcome !== iv.outcome) changed.outcome = set.outcome;
  if (set.scheduledAt !== undefined && set.scheduledAt !== iv.scheduledAt) changed.scheduledAt = set.scheduledAt;
  if (Object.keys(changed).length) {
    recordTimelineEvent(userId, { applicationId: iv.applicationId, jobId: iv.jobId, type: "interview", timezone: set.timezone ?? iv.timezone, payload: { action: "updated", interviewId: iv.id, roundName: set.roundName ?? iv.roundName, ...changed } });
  }
  if (patch.setStatusInterviewing) changeStatus(userId, iv.jobId, { status: "interviewing", applicationId: iv.applicationId, reason: "Interview scheduled" });
  return getInterview(userId, iv.id);
}

export function deleteInterview(userId: string, id: string) {
  const iv = getInterview(userId, id);
  getDb().delete(schema.interviews).where(eq(schema.interviews.id, iv.id)).run();
  recordTimelineEvent(userId, { applicationId: iv.applicationId, jobId: iv.jobId, type: "interview", payload: { action: "deleted", interviewId: iv.id, roundName: iv.roundName } });
  audit(userId, "tracker.interview_delete", "interview", iv.id);
  return { ok: true };
}

/** Build a standards-compliant .ics for an interview round (no calendar credentials needed). */
export function interviewIcs(userId: string, id: string): { filename: string; content: string } {
  const iv = getInterview(userId, id);
  if (!iv.scheduledAt) throw badRequest("Set the interview date, time and time zone before downloading a calendar file");
  const job = getOwned(schema.jobs, iv.jobId, userId, "Job");
  const end = iv.durationMinutes && iv.durationMinutes > 0 ? new Date(Date.parse(iv.scheduledAt) + iv.durationMinutes * 60_000).toISOString() : null;
  const desc = [
    `${job.title}${job.companyName ? ` — ${job.companyName}` : ""}`,
    `Round: ${iv.roundName}${iv.roundType ? ` (${ROUND_TYPE_LABEL[iv.roundType] ?? iv.roundType})` : ""}`,
    `Local time: ${formatInZone(iv.scheduledAt, iv.timezone)}`,
    iv.durationMinutes ? null : "Duration not recorded.",
    iv.notes?.trim() ? `Notes: ${iv.notes.trim()}` : null,
  ]
    .filter(Boolean)
    .join("\n");
  const isUrl = !!iv.location && /^https?:\/\//i.test(iv.location.trim());
  const content = buildIcs({
    uid: `interview-${iv.id}@careeros.local`,
    title: `Interview: ${iv.roundName} — ${job.companyName ?? job.title}`,
    start: iv.scheduledAt,
    end,
    timezone: iv.timezone,
    description: desc,
    location: iv.location,
    url: isUrl ? iv.location : null,
  });
  const safe = `${job.companyName ?? job.title}_${iv.roundName}`.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "interview";
  return { filename: `${safe}.ics`, content };
}
