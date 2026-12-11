import "server-only";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { getDb, schema } from "../../db";
import { addDays, dateInZone } from "../../calendar/timezone";
import { TERMINAL_STATUSES } from "./constants";

export const UPCOMING_INTERVIEW_DAYS = 14;
export const DUE_FOLLOW_UP_DAYS = 7;

export interface DueInterview {
  id: string;
  jobId: string;
  applicationId: string | null;
  jobTitle: string;
  companyName: string | null;
  roundName: string;
  roundType: string | null;
  scheduledAt: string;
  timezone: string | null;
  durationMinutes: number | null;
  location: string | null;
  icsUrl: string;
}
export interface DueFollowUp {
  applicationId: string;
  jobId: string;
  jobTitle: string;
  companyName: string | null;
  attemptNo: number;
  status: string;
  followUpDate: string;
  daysOverdue: number; // negative = days until due
}

/**
 * In-app due indicators (FR-16): scheduled interviews in the next 14 days, follow-ups whose date has passed
 * (overdue) and follow-ups due today or within the next 7 days. "Today" uses the user's preferred time zone
 * (UTC when unset). Archived jobs/applications and closed outcomes are excluded.
 */
export function getDueItems(userId: string, now: Date = new Date()): { upcomingInterviews: DueInterview[]; overdueFollowUps: DueFollowUp[]; dueFollowUps: DueFollowUp[] } {
  const db = getDb();
  const tz = db.select({ timezone: schema.preferences.timezone }).from(schema.preferences).where(eq(schema.preferences.userId, userId)).get()?.timezone ?? null;
  const jobs = new Map(
    db
      .select({ id: schema.jobs.id, title: schema.jobs.title, companyName: schema.jobs.companyName, archivedAt: schema.jobs.archivedAt })
      .from(schema.jobs)
      .where(eq(schema.jobs.userId, userId))
      .all()
      .map((j) => [j.id, j]),
  );
  const nowIso = now.toISOString();
  const horizon = new Date(now.getTime() + UPCOMING_INTERVIEW_DAYS * 86400_000).toISOString();
  const upcomingInterviews = db
    .select()
    .from(schema.interviews)
    .where(and(eq(schema.interviews.userId, userId), eq(schema.interviews.status, "scheduled"), isNotNull(schema.interviews.scheduledAt)))
    .orderBy(asc(schema.interviews.scheduledAt))
    .all()
    .filter((i) => i.scheduledAt! >= nowIso && i.scheduledAt! <= horizon && jobs.has(i.jobId) && !jobs.get(i.jobId)!.archivedAt)
    .map((i) => ({
      id: i.id,
      jobId: i.jobId,
      applicationId: i.applicationId,
      jobTitle: jobs.get(i.jobId)!.title,
      companyName: jobs.get(i.jobId)!.companyName,
      roundName: i.roundName,
      roundType: i.roundType,
      scheduledAt: i.scheduledAt!,
      timezone: i.timezone,
      durationMinutes: i.durationMinutes,
      location: i.location,
      icsUrl: `/api/interviews/${i.id}/ics`,
    }));

  const today = dateInZone(now, tz);
  const dueLimit = addDays(today, DUE_FOLLOW_UP_DAYS);
  const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400_000);
  const followUps = db
    .select()
    .from(schema.applications)
    .where(and(eq(schema.applications.userId, userId), isNotNull(schema.applications.followUpDate)))
    .all()
    .filter((a) => !a.archivedAt && !(TERMINAL_STATUSES as readonly string[]).includes(a.status) && jobs.has(a.jobId) && !jobs.get(a.jobId)!.archivedAt)
    .map((a) => ({
      applicationId: a.id,
      jobId: a.jobId,
      jobTitle: jobs.get(a.jobId)!.title,
      companyName: jobs.get(a.jobId)!.companyName,
      attemptNo: a.attemptNo,
      status: a.status,
      followUpDate: a.followUpDate!,
      daysOverdue: dayDiff(today, a.followUpDate!),
    }))
    .sort((a, b) => a.followUpDate.localeCompare(b.followUpDate));
  return {
    upcomingInterviews,
    overdueFollowUps: followUps.filter((f) => f.followUpDate < today),
    dueFollowUps: followUps.filter((f) => f.followUpDate >= today && f.followUpDate <= dueLimit),
  };
}
