import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "../../db";
import { newId, nowIso } from "../../util";
import { badRequest } from "../../errors";
import { getOwned } from "../ownership";
import { computeAnalytics, normalizeFilters, type AnalyticsData, type AnalyticsFilters } from "../../analytics/metrics";

/** Load the user's application history in the shape the pure analytics functions expect. */
export function loadAnalyticsData(userId: string): AnalyticsData {
  const db = getDb();
  const analysed = new Set(
    db
      .select({ jobId: schema.analysisVersions.jobId })
      .from(schema.analysisVersions)
      .where(eq(schema.analysisVersions.userId, userId))
      .all()
      .map((r) => r.jobId),
  );
  const jobs = db
    .select({ id: schema.jobs.id, title: schema.jobs.title, companyName: schema.jobs.companyName, locationText: schema.jobs.locationText, createdAt: schema.jobs.createdAt })
    .from(schema.jobs)
    .where(eq(schema.jobs.userId, userId))
    .all()
    .map((j) => ({ ...j, analysed: analysed.has(j.id) }));
  const attempts = db
    .select({
      id: schema.applications.id,
      jobId: schema.applications.jobId,
      attemptNo: schema.applications.attemptNo,
      isPrimary: schema.applications.isPrimary,
      status: schema.applications.status,
      channel: schema.applications.channel,
      appliedAt: schema.applications.appliedAt,
      appliedDateUnknown: schema.applications.appliedDateUnknown,
      submittedResumeVersionId: schema.applications.submittedResumeVersionId,
      createdAt: schema.applications.createdAt,
    })
    .from(schema.applications)
    .where(eq(schema.applications.userId, userId))
    .all();
  const events = db
    .select({ applicationId: schema.applicationEvents.applicationId, jobId: schema.applicationEvents.jobId, type: schema.applicationEvents.type, toStatus: schema.applicationEvents.toStatus, occurredAt: schema.applicationEvents.occurredAt })
    .from(schema.applicationEvents)
    .where(eq(schema.applicationEvents.userId, userId))
    .all();
  const interviews = db
    .select({ applicationId: schema.interviews.applicationId, jobId: schema.interviews.jobId, roundType: schema.interviews.roundType, status: schema.interviews.status })
    .from(schema.interviews)
    .where(eq(schema.interviews.userId, userId))
    .all();
  const offers = db.select({ applicationId: schema.offers.applicationId, jobId: schema.offers.jobId }).from(schema.offers).where(eq(schema.offers.userId, userId)).all();
  return { jobs, attempts, events, interviews, offers };
}

/** Filter options derived from the user's own data (never hard-coded values). */
export function analyticsOptions(userId: string, data: AnalyticsData) {
  const db = getDb();
  const usedVersionIds = new Set(data.attempts.map((a) => a.submittedResumeVersionId).filter(Boolean) as string[]);
  const versions = usedVersionIds.size
    ? db
        .select({ id: schema.resumeVersions.id, name: schema.resumeVersions.name, version: schema.resumeVersions.version })
        .from(schema.resumeVersions)
        .where(eq(schema.resumeVersions.userId, userId))
        .all()
        .filter((v) => usedVersionIds.has(v.id))
    : [];
  return {
    channels: [...new Set(data.attempts.map((a) => a.channel).filter(Boolean) as string[])].sort(),
    companies: [...new Set(data.jobs.map((j) => j.companyName?.trim()).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b)),
    resumeVersions: versions.map((v) => ({ id: v.id, label: `${v.name} (v${v.version})` })),
  };
}

export function getAnalytics(userId: string, filters: AnalyticsFilters) {
  const data = loadAnalyticsData(userId);
  return { result: computeAnalytics(data, filters), options: analyticsOptions(userId, data) };
}

export function filtersFromQuery(q: URLSearchParams): AnalyticsFilters {
  return normalizeFilters(Object.fromEntries(q.entries()));
}

// Saved filters (analytics_filters)
export function listSavedFilters(userId: string) {
  return getDb().select().from(schema.analyticsFilters).where(eq(schema.analyticsFilters.userId, userId)).orderBy(desc(schema.analyticsFilters.createdAt)).all();
}

export function saveFilter(userId: string, name: string, filters: Record<string, unknown>) {
  if (!name.trim()) throw badRequest("Name is required");
  const id = newId();
  getDb()
    .insert(schema.analyticsFilters)
    .values({ id, userId, name: name.trim().slice(0, 120), filters: normalizeFilters(filters) as Record<string, unknown>, createdAt: nowIso() })
    .run();
  return getOwned(schema.analyticsFilters, id, userId, "Saved filter");
}

export function deleteSavedFilter(userId: string, id: string) {
  const f = getOwned(schema.analyticsFilters, id, userId, "Saved filter");
  getDb()
    .delete(schema.analyticsFilters)
    .where(and(eq(schema.analyticsFilters.id, f.id), eq(schema.analyticsFilters.userId, userId)))
    .run();
  return { ok: true };
}
