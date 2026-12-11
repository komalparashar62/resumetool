import "server-only";
import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { getDb, getSqlite, schema } from "../../db";
import type { JobStatus } from "../../db/schema";
import { newId, nowIso } from "../../util";
import { AppError, badRequest, conflict, notFound } from "../../errors";
import { audit } from "../../audit";
import { findOwned, getOwned } from "../ownership";
import { ensurePrimaryApplication, JOB_STATUSES, setJobStatus } from "../jobStatus";
import { isValidTimeZone, zonedLocalToUtc } from "../../calendar/timezone";
import { PRE_APPLIED_STATUSES, TERMINAL_STATUSES } from "./constants";

type Application = typeof schema.applications.$inferSelect;

const isTerminal = (s: string) => (TERMINAL_STATUSES as readonly string[]).includes(s);
const isPreApplied = (s: string) => (PRE_APPLIED_STATUSES as readonly string[]).includes(s);

/** Convert a local wall-clock time + IANA zone to UTC, or throw a 400 with a clear message. */
export function resolveInstant(local: string | null | undefined, timezone: string | null | undefined, label = "date/time"): { utc: string | null; timezone: string | null } {
  if (!local) return { utc: null, timezone: timezone ?? null };
  if (!isValidTimeZone(timezone)) throw badRequest(`A valid IANA time zone is required for the ${label} (e.g. Europe/London)`);
  const utc = zonedLocalToUtc(local, timezone);
  if (!utc) throw badRequest(`Invalid ${label}: ${local}`);
  return { utc, timezone };
}

/** Load an application owned by the user (404 otherwise), optionally asserting it belongs to `jobId`. */
export function getApplication(userId: string, applicationId: string, jobId?: string): Application {
  const app = getOwned(schema.applications, applicationId, userId, "Application");
  if (jobId && app.jobId !== jobId) throw notFound("Application");
  return app;
}

function insertEvent(userId: string, ev: { applicationId: string | null; jobId: string; type: string; fromStatus?: string | null; toStatus?: string | null; occurredAt?: string | null; timezone?: string | null; reason?: string | null; payload?: Record<string, unknown> }) {
  const now = nowIso();
  const row = {
    id: newId(),
    userId,
    applicationId: ev.applicationId,
    jobId: ev.jobId,
    type: ev.type,
    fromStatus: ev.fromStatus ?? null,
    toStatus: ev.toStatus ?? null,
    occurredAt: ev.occurredAt ?? now,
    timezone: ev.timezone ?? null,
    reason: ev.reason ?? null,
    payload: ev.payload ?? {},
    createdAt: now,
  };
  getDb().insert(schema.applicationEvents).values(row).run();
  return row;
}
export { insertEvent as recordTimelineEvent };

// ───────────────────────────── Status ─────────────────────────────

export interface StatusChangeInput {
  status: JobStatus;
  applicationId?: string | null;
  reason?: string | null;
  occurredAtLocal?: string | null;
  timezone?: string | null;
  note?: string | null;
}

/**
 * Change the tracker status of a job/application attempt with timestamped history.
 * Flexible transitions and manual jumps are allowed (e.g. saved → rejected). Reopening a terminal
 * outcome requires a reason. "applied" requires explicit confirmation via markApplied() unless the
 * attempt already has a confirmed submission (correction back to applied).
 */
export function changeStatus(userId: string, jobId: string, input: StatusChangeInput) {
  if (!JOB_STATUSES.includes(input.status)) throw badRequest(`Unknown status ${input.status}`);
  const job = getOwned(schema.jobs, jobId, userId, "Job");
  const app = input.applicationId ? getApplication(userId, input.applicationId, jobId) : ensurePrimaryApplication(userId, jobId);
  const to = input.status;
  if (to === "applied" && !app.appliedAt && !app.appliedDateUnknown) {
    throw new AppError("confirmation_required", "Use “Mark applied” to confirm the submission (channel, date and submitted resume).", 400);
  }
  let reason = input.reason?.trim() || null;
  if (isTerminal(app.status) && !isTerminal(to) && !reason) throw badRequest("A reason is required to reopen a closed application");
  // A separate attempt progressing while the job shows another attempt's closed outcome is not a reopen of that attempt.
  if (!reason && !app.isPrimary && isTerminal(job.status) && !isTerminal(to)) reason = `Application attempt #${app.attemptNo} moved to ${to}`;
  const when = resolveInstant(input.occurredAtLocal, input.timezone, "status date");
  const payload: Record<string, unknown> = input.note?.trim() ? { note: input.note.trim() } : {};
  if (job.status !== to) {
    setJobStatus(userId, jobId, to, { reason, occurredAt: when.utc, timezone: when.timezone, payload, applicationId: app.id });
  } else if (app.status !== to) {
    // Job already shows this status (e.g. via another attempt): record the change on this attempt only.
    getDb().update(schema.applications).set({ status: to, updatedAt: nowIso() }).where(eq(schema.applications.id, app.id)).run();
    insertEvent(userId, { applicationId: app.id, jobId, type: isTerminal(app.status) && !isTerminal(to) ? "reopen" : "status_change", fromStatus: app.status, toStatus: to, occurredAt: when.utc, timezone: when.timezone, reason, payload });
  } else {
    return { job, application: app, changed: false };
  }
  audit(userId, "tracker.status_change", "application", app.id, { from: app.status, to });
  return { job: getOwned(schema.jobs, jobId, userId, "Job"), application: getApplication(userId, app.id), changed: true };
}

// ───────────────────────────── Attempts & details ─────────────────────────────

export function createAttempt(userId: string, input: { jobId: string; channel?: string | null; source?: string | null; notes?: string | null }) {
  const job = getOwned(schema.jobs, input.jobId, userId, "Job");
  const primary = ensurePrimaryApplication(userId, job.id);
  const db = getDb();
  const max = db
    .select({ n: schema.applications.attemptNo })
    .from(schema.applications)
    .where(and(eq(schema.applications.userId, userId), eq(schema.applications.jobId, job.id)))
    .orderBy(desc(schema.applications.attemptNo))
    .get();
  const now = nowIso();
  const id = newId();
  const attemptNo = Math.max(max?.n ?? 1, primary.attemptNo) + 1;
  db.insert(schema.applications)
    .values({ id, userId, jobId: job.id, attemptNo, isPrimary: false, status: "saved", channel: input.channel ?? null, source: input.source ?? null, notes: input.notes ?? null, jdVersionId: job.currentJdVersionId, createdAt: now, updatedAt: now })
    .run();
  insertEvent(userId, { applicationId: id, jobId: job.id, type: "status_change", fromStatus: null, toStatus: "saved", payload: { note: `Application attempt #${attemptNo} created` } });
  audit(userId, "tracker.attempt_create", "application", id, { attemptNo });
  return getApplication(userId, id);
}

export interface ApplicationPatch {
  channel?: string | null;
  source?: string | null;
  notes?: string | null;
  followUpDate?: string | null;
  recruiterContactId?: string | null;
  researchVersionId?: string | null;
  interviewPlanId?: string | null;
  jdVersionId?: string | null;
  archived?: boolean;
}

/** Edit application details. Submitted snapshot fields (export, resume version, fit snapshot, applied date) are not editable. */
export function updateApplication(userId: string, applicationId: string, patch: ApplicationPatch) {
  const app = getApplication(userId, applicationId);
  const set: Partial<typeof schema.applications.$inferInsert> = {};
  if (patch.channel !== undefined) set.channel = patch.channel;
  if (patch.source !== undefined) set.source = patch.source?.trim() || null;
  if (patch.notes !== undefined) set.notes = patch.notes;
  if (patch.followUpDate !== undefined) {
    if (patch.followUpDate && !/^\d{4}-\d{2}-\d{2}$/.test(patch.followUpDate)) throw badRequest("Follow-up date must be YYYY-MM-DD");
    set.followUpDate = patch.followUpDate || null;
  }
  if (patch.recruiterContactId !== undefined) {
    if (patch.recruiterContactId) getOwned(schema.contacts, patch.recruiterContactId, userId, "Contact");
    set.recruiterContactId = patch.recruiterContactId || null;
  }
  if (patch.researchVersionId !== undefined) {
    if (patch.researchVersionId) getOwned(schema.researchVersions, patch.researchVersionId, userId, "Research version");
    set.researchVersionId = patch.researchVersionId || null;
  }
  if (patch.interviewPlanId !== undefined) {
    if (patch.interviewPlanId) {
      const plan = getOwned(schema.interviewPlans, patch.interviewPlanId, userId, "Interview plan");
      if (plan.jobId !== app.jobId) throw badRequest("That preparation plan belongs to another job");
    }
    set.interviewPlanId = patch.interviewPlanId || null;
  }
  if (patch.jdVersionId !== undefined) {
    if (app.appliedAt || app.appliedDateUnknown) throw badRequest("The JD snapshot of a submitted application cannot be changed");
    if (patch.jdVersionId) {
      const jdv = getOwned(schema.jdVersions, patch.jdVersionId, userId, "JD version");
      if (jdv.jobId !== app.jobId) throw badRequest("That JD version belongs to another job");
    }
    set.jdVersionId = patch.jdVersionId || null;
  }
  if (patch.archived !== undefined) set.archivedAt = patch.archived ? (app.archivedAt ?? nowIso()) : null;
  if (!Object.keys(set).length) return app;
  set.updatedAt = nowIso();
  getDb().update(schema.applications).set(set).where(eq(schema.applications.id, app.id)).run();
  if (patch.followUpDate !== undefined && (patch.followUpDate || null) !== app.followUpDate) {
    insertEvent(userId, { applicationId: app.id, jobId: app.jobId, type: "follow_up", payload: { followUpDate: patch.followUpDate || null } });
  }
  if (patch.archived !== undefined && patch.archived !== !!app.archivedAt) audit(userId, patch.archived ? "tracker.archive" : "tracker.unarchive", "application", app.id);
  return getApplication(userId, app.id);
}

// ───────────────────────────── Mark applied ─────────────────────────────

/** Copy of the latest analysis' fit/coverage/recommendation/eligibility at the time of applying. */
export function buildFitSnapshot(userId: string, jobId: string) {
  const a = getDb()
    .select()
    .from(schema.analysisVersions)
    .where(and(eq(schema.analysisVersions.userId, userId), eq(schema.analysisVersions.jobId, jobId)))
    .orderBy(desc(schema.analysisVersions.version), desc(schema.analysisVersions.createdAt))
    .get();
  if (!a) return { analysisVersionId: null, snapshot: null };
  const elig = a.eligibility ?? [];
  return {
    analysisVersionId: a.id,
    snapshot: {
      analysisVersionId: a.id,
      analysisVersion: a.version,
      jdVersionId: a.jdVersionId,
      fitScore: a.fitScore,
      assessmentCoverage: a.assessmentCoverage,
      keywordCoverage: a.keywordCoverage ? { percent: a.keywordCoverage.percent, matched: a.keywordCoverage.matched, total: a.keywordCoverage.total, resumeVersionId: a.keywordCoverage.resumeVersionId } : null,
      recommendation: a.recommendation,
      recommendationReason: a.recommendationReason,
      eligibility: elig.map((e) => ({ condition: e.condition, type: e.type, state: e.state, nonNegotiable: e.nonNegotiable })),
      eligibilitySummary: {
        meets: elig.filter((e) => e.state === "meets").length,
        doesNotMeet: elig.filter((e) => e.state === "does_not_meet").length,
        unknown: elig.filter((e) => e.state === "unknown").length,
      },
      stale: a.stale,
      analysedAt: a.createdAt,
      capturedAt: nowIso(),
    } as Record<string, unknown>,
  };
}

export interface MarkAppliedInput {
  channel: string;
  source?: string | null;
  dateUnknown?: boolean;
  appliedAtLocal?: string | null;
  timezone?: string | null;
  outsideTool?: boolean;
  exportId?: string | null;
  notes?: string | null;
}

/** Exports the user may pick as the submitted file for this job: the job's resume versions plus general (job-less) ones. */
export function listJobExports(userId: string, jobId: string) {
  const db = getDb();
  return db
    .select({
      id: schema.resumeExports.id,
      format: schema.resumeExports.format,
      filename: schema.resumeExports.filename,
      createdAt: schema.resumeExports.createdAt,
      validated: schema.resumeExports.validated,
      fileHash: schema.resumeExports.fileHash,
      resumeVersionId: schema.resumeVersions.id,
      resumeVersionName: schema.resumeVersions.name,
      resumeVersionNo: schema.resumeVersions.version,
      resumeVersionStatus: schema.resumeVersions.status,
      resumeJobId: schema.resumeVersions.jobId,
      localeCode: schema.resumeVersions.localeCode,
    })
    .from(schema.resumeExports)
    .innerJoin(schema.resumeVersions, eq(schema.resumeExports.resumeVersionId, schema.resumeVersions.id))
    .where(eq(schema.resumeExports.userId, userId))
    .orderBy(desc(schema.resumeExports.createdAt))
    .all()
    .filter((e) => e.resumeJobId === jobId || e.resumeJobId === null)
    .map((e) => ({ ...e, forThisJob: e.resumeJobId === jobId, downloadUrl: `/api/exports/${e.id}/download` }));
}

/**
 * Explicit user confirmation that an application was submitted. Captures the exact export/resume version,
 * a fit snapshot, JD/research/prep references and the applied date (UTC + original zone) or "unknown".
 * The chosen resume version becomes `submitted` (immutable). Never sends anything.
 */
export function markApplied(userId: string, applicationId: string, input: MarkAppliedInput) {
  const db = getDb();
  const app = getApplication(userId, applicationId);
  const job = getOwned(schema.jobs, app.jobId, userId, "Job");
  if (app.appliedAt || app.appliedDateUnknown || app.submittedExportId) throw conflict("This application attempt is already marked applied. Create a new attempt for a separate submission.");
  if (!input.channel) throw badRequest("Channel is required");
  let appliedAt: string | null = null;
  let timezone: string | null = input.timezone ?? null;
  if (!input.dateUnknown) {
    if (!input.appliedAtLocal) throw badRequest("Enter the applied date/time and time zone, or choose “date unknown”");
    const r = resolveInstant(input.appliedAtLocal, input.timezone, "applied date");
    appliedAt = r.utc;
    timezone = r.timezone;
    if (appliedAt && Date.parse(appliedAt) > Date.now() + 5 * 60_000) throw badRequest("The applied date cannot be in the future");
  }
  let exportRow: typeof schema.resumeExports.$inferSelect | null = null;
  let resumeVersion: typeof schema.resumeVersions.$inferSelect | null = null;
  if (input.exportId) {
    exportRow = getOwned(schema.resumeExports, input.exportId, userId, "Export");
    resumeVersion = getOwned(schema.resumeVersions, exportRow.resumeVersionId, userId, "Resume version");
    if (resumeVersion.jobId && resumeVersion.jobId !== job.id) throw badRequest("That export belongs to a resume for another job");
    const used = db.select({ id: schema.applications.id }).from(schema.applications).where(eq(schema.applications.submittedExportId, exportRow.id)).get();
    if (used) throw conflict("That export is already recorded as submitted for another application attempt. Export a fresh copy for a new submission.");
  }
  const fit = buildFitSnapshot(userId, job.id);
  const research = db
    .select({ id: schema.researchVersions.id })
    .from(schema.researchVersions)
    .where(and(eq(schema.researchVersions.userId, userId), eq(schema.researchVersions.jobId, job.id), inArray(schema.researchVersions.status, ["succeeded", "partial"])))
    .orderBy(desc(schema.researchVersions.version))
    .get();
  const plan = db
    .select({ id: schema.interviewPlans.id })
    .from(schema.interviewPlans)
    .where(and(eq(schema.interviewPlans.userId, userId), eq(schema.interviewPlans.jobId, job.id)))
    .orderBy(desc(schema.interviewPlans.version))
    .get();
  const now = nowIso();
  const tx = getSqlite().transaction(() => {
    db.update(schema.applications)
      .set({
        channel: input.channel,
        source: input.source?.trim() || app.source,
        appliedAt,
        appliedDateUnknown: !!input.dateUnknown,
        appliedOutsideTool: !!input.outsideTool,
        submittedExportId: exportRow?.id ?? null,
        submittedResumeVersionId: resumeVersion?.id ?? null,
        jdVersionId: app.jdVersionId ?? job.currentJdVersionId,
        analysisVersionId: fit.analysisVersionId,
        fitSnapshot: fit.snapshot,
        researchVersionId: app.researchVersionId ?? research?.id ?? null,
        interviewPlanId: app.interviewPlanId ?? plan?.id ?? null,
        notes: input.notes?.trim() ? [app.notes, input.notes.trim()].filter(Boolean).join("\n\n") : app.notes,
        updatedAt: now,
      })
      .where(eq(schema.applications.id, app.id))
      .run();
    if (resumeVersion && resumeVersion.status !== "submitted") {
      // Submitted snapshots are immutable; the resume package blocks edits to submitted versions.
      db.update(schema.resumeVersions).set({ status: "submitted", updatedAt: now }).where(eq(schema.resumeVersions.id, resumeVersion.id)).run();
    }
    insertEvent(userId, {
      applicationId: app.id,
      jobId: job.id,
      type: "applied",
      occurredAt: appliedAt ?? now,
      timezone,
      payload: {
        channel: input.channel,
        dateUnknown: !!input.dateUnknown,
        outsideTool: !!input.outsideTool,
        exportId: exportRow?.id ?? null,
        exportFilename: exportRow?.filename ?? null,
        resumeVersionId: resumeVersion?.id ?? null,
        recordedAt: now,
      },
    });
  });
  tx();
  // Status: move pre-application attempts to "applied"; keep later stages (e.g. a rejection recorded first).
  if (isPreApplied(app.status)) {
    const reopenReason = isTerminal(job.status) ? `New application attempt #${app.attemptNo} submitted` : null;
    changeStatus(userId, job.id, { status: "applied", applicationId: app.id, reason: reopenReason });
  }
  audit(userId, "tracker.mark_applied", "application", app.id, { exportId: exportRow?.id ?? null, dateUnknown: !!input.dateUnknown, channel: input.channel });
  return getApplication(userId, app.id);
}

// ───────────────────────────── Timeline ─────────────────────────────

export interface TimelineEventInput {
  applicationId?: string | null;
  type: "note" | "response";
  text: string;
  responseKind?: string | null;
  occurredAtLocal?: string | null;
  timezone?: string | null;
}

/** Add a manual note or "response received" event to a job's timeline. */
export function addTimelineEvent(userId: string, jobId: string, input: TimelineEventInput) {
  getOwned(schema.jobs, jobId, userId, "Job");
  const app = input.applicationId ? getApplication(userId, input.applicationId, jobId) : ensurePrimaryApplication(userId, jobId);
  if (!input.text.trim()) throw badRequest("Text is required");
  const when = resolveInstant(input.occurredAtLocal, input.timezone, "event date");
  const ev = insertEvent(userId, {
    applicationId: app.id,
    jobId,
    type: input.type,
    occurredAt: when.utc,
    timezone: when.timezone,
    payload: { text: input.text.trim(), ...(input.type === "response" ? { responseKind: input.responseKind ?? "other" } : {}) },
  });
  return ev;
}

export function listTimeline(userId: string, jobId: string) {
  return getDb()
    .select()
    .from(schema.applicationEvents)
    .where(and(eq(schema.applicationEvents.userId, userId), eq(schema.applicationEvents.jobId, jobId)))
    .orderBy(desc(schema.applicationEvents.occurredAt), desc(schema.applicationEvents.createdAt))
    .all();
}

// ───────────────────────────── Read models ─────────────────────────────

function exportInfo(userId: string, exportId: string | null) {
  if (!exportId) return null;
  const e = findOwned(schema.resumeExports, exportId, userId);
  if (!e) return { id: exportId, available: false as const };
  return { id: e.id, available: true as const, filename: e.filename, format: e.format, createdAt: e.createdAt, fileHash: e.fileHash, size: e.size, downloadUrl: `/api/exports/${e.id}/download` };
}

function resumeInfo(userId: string, id: string | null) {
  if (!id) return null;
  const r = findOwned(schema.resumeVersions, id, userId);
  if (!r) return { id, available: false as const };
  return { id: r.id, available: true as const, name: r.name, version: r.version, status: r.status, localeCode: r.localeCode, createdAt: r.createdAt, jobId: r.jobId };
}

export function applicationView(userId: string, app: Application) {
  const contact = app.recruiterContactId ? findOwned(schema.contacts, app.recruiterContactId, userId) : null;
  return {
    ...app,
    submittedExport: exportInfo(userId, app.submittedExportId),
    submittedResumeVersion: resumeInfo(userId, app.submittedResumeVersionId),
    recruiterContact: contact ? { id: contact.id, name: contact.name, role: contact.role } : null,
  };
}

/** Everything the job workspace "Application" tab needs. Lazily creates the primary application record. */
export function getJobApplicationWorkspace(userId: string, jobId: string) {
  const db = getDb();
  const job = getOwned(schema.jobs, jobId, userId, "Job");
  ensurePrimaryApplication(userId, jobId);
  const apps = db
    .select()
    .from(schema.applications)
    .where(and(eq(schema.applications.userId, userId), eq(schema.applications.jobId, jobId)))
    .orderBy(asc(schema.applications.attemptNo))
    .all();
  const interviews = db
    .select()
    .from(schema.interviews)
    .where(and(eq(schema.interviews.userId, userId), eq(schema.interviews.jobId, jobId)))
    .orderBy(asc(schema.interviews.scheduledAt))
    .all();
  const contactsRows = db.select().from(schema.contacts).where(eq(schema.contacts.userId, userId)).all();
  const contacts = contactsRows.filter((c) => c.jobId === jobId || (job.companyId && c.companyId === job.companyId));
  const offers = db
    .select()
    .from(schema.offers)
    .where(and(eq(schema.offers.userId, userId), eq(schema.offers.jobId, jobId)))
    .orderBy(desc(schema.offers.createdAt))
    .all();
  const latestAnalysis = db
    .select({ id: schema.analysisVersions.id, version: schema.analysisVersions.version, fitScore: schema.analysisVersions.fitScore, recommendation: schema.analysisVersions.recommendation, stale: schema.analysisVersions.stale, createdAt: schema.analysisVersions.createdAt })
    .from(schema.analysisVersions)
    .where(and(eq(schema.analysisVersions.userId, userId), eq(schema.analysisVersions.jobId, jobId)))
    .orderBy(desc(schema.analysisVersions.version))
    .get();
  const research = db
    .select({ id: schema.researchVersions.id, version: schema.researchVersions.version, status: schema.researchVersions.status, createdAt: schema.researchVersions.createdAt })
    .from(schema.researchVersions)
    .where(and(eq(schema.researchVersions.userId, userId), eq(schema.researchVersions.jobId, jobId)))
    .orderBy(desc(schema.researchVersions.version))
    .all();
  const plans = db
    .select({ id: schema.interviewPlans.id, version: schema.interviewPlans.version, status: schema.interviewPlans.status, createdAt: schema.interviewPlans.createdAt })
    .from(schema.interviewPlans)
    .where(and(eq(schema.interviewPlans.userId, userId), eq(schema.interviewPlans.jobId, jobId)))
    .orderBy(desc(schema.interviewPlans.version))
    .all();
  const jdVersions = db
    .select({ id: schema.jdVersions.id, version: schema.jdVersions.version, createdAt: schema.jdVersions.createdAt })
    .from(schema.jdVersions)
    .where(and(eq(schema.jdVersions.userId, userId), eq(schema.jdVersions.jobId, jobId)))
    .orderBy(desc(schema.jdVersions.version))
    .all();
  return {
    job: {
      id: job.id,
      title: job.title,
      companyName: job.companyName,
      companyId: job.companyId,
      locationText: job.locationText,
      status: job.status,
      statusChangedAt: job.statusChangedAt,
      source: job.source,
      sourceUrl: job.sourceUrl,
      archivedAt: job.archivedAt,
      currentJdVersionId: job.currentJdVersionId,
      analysisStatus: job.analysisStatus,
      resumeStatus: job.resumeStatus,
      researchStatus: job.researchStatus,
      prepStatus: job.prepStatus,
    },
    applications: apps.map((a) => applicationView(userId, a)),
    events: listTimeline(userId, jobId),
    interviews,
    contacts,
    offers,
    exports: listJobExports(userId, jobId),
    latestAnalysis: latestAnalysis ?? null,
    research,
    plans,
    jdVersions,
  };
}

/** Pipeline rows for the tracker board/list: one per job with its primary application summary. */
export function listPipeline(userId: string) {
  const db = getDb();
  const jobs = db.select().from(schema.jobs).where(eq(schema.jobs.userId, userId)).orderBy(desc(schema.jobs.updatedAt)).all();
  const apps = db.select().from(schema.applications).where(eq(schema.applications.userId, userId)).all();
  const now = nowIso();
  const upcoming = db
    .select()
    .from(schema.interviews)
    .where(and(eq(schema.interviews.userId, userId), eq(schema.interviews.status, "scheduled"), isNotNull(schema.interviews.scheduledAt)))
    .orderBy(asc(schema.interviews.scheduledAt))
    .all()
    .filter((i) => (i.scheduledAt ?? "") >= now);
  const appsByJob = new Map<string, Application[]>();
  for (const a of apps) (appsByJob.get(a.jobId) ?? appsByJob.set(a.jobId, []).get(a.jobId)!).push(a);
  return jobs.map((j) => {
    const list = (appsByJob.get(j.id) ?? []).sort((a, b) => a.attemptNo - b.attemptNo);
    const primary = list.find((a) => a.isPrimary) ?? list[0] ?? null;
    const latest = list[list.length - 1] ?? null;
    const next = upcoming.find((i) => i.jobId === j.id) ?? null;
    return {
      jobId: j.id,
      title: j.title,
      companyName: j.companyName,
      locationText: j.locationText,
      status: j.status,
      statusChangedAt: j.statusChangedAt,
      createdAt: j.createdAt,
      updatedAt: j.updatedAt,
      canonicalUrl: j.canonicalUrl,
      duplicateOfJobId: j.duplicateOfJobId,
      archived: !!j.archivedAt || !!primary?.archivedAt,
      applicationId: primary?.id ?? null,
      attempts: list.length,
      channel: latest?.channel ?? primary?.channel ?? null,
      appliedAt: latest?.appliedAt ?? primary?.appliedAt ?? null,
      appliedDateUnknown: !!(latest?.appliedDateUnknown || primary?.appliedDateUnknown),
      followUpDate: list.map((a) => a.followUpDate).filter(Boolean).sort()[0] ?? null,
      nextInterview: next ? { id: next.id, roundName: next.roundName, scheduledAt: next.scheduledAt, timezone: next.timezone } : null,
    };
  });
}

/**
 * Duplicate review: jobs flagged as duplicates by intake, or sharing a canonical URL / content hash.
 * Read-only — nothing is merged or deleted here.
 */
export function listDuplicateGroups(userId: string) {
  const jobs = getDb().select().from(schema.jobs).where(eq(schema.jobs.userId, userId)).all();
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const summary = (j: (typeof jobs)[number]) => ({ id: j.id, title: j.title, companyName: j.companyName, status: j.status, createdAt: j.createdAt, canonicalUrl: j.canonicalUrl, duplicateDecision: j.duplicateDecision, archived: !!j.archivedAt });
  const groups: { reason: "flagged_duplicate" | "same_canonical_url" | "same_content"; key: string; jobs: ReturnType<typeof summary>[]; reviewed: boolean }[] = [];
  const seen = new Set<string>();
  const flagged = new Map<string, Set<string>>();
  for (const j of jobs) {
    if (j.duplicateOfJobId && byId.has(j.duplicateOfJobId)) (flagged.get(j.duplicateOfJobId) ?? flagged.set(j.duplicateOfJobId, new Set()).get(j.duplicateOfJobId)!).add(j.id);
  }
  for (const [root, ids] of flagged) {
    const members = [root, ...ids].map((id) => byId.get(id)!);
    groups.push({ reason: "flagged_duplicate", key: root, jobs: members.map(summary), reviewed: members.filter((m) => m.id !== root).every((m) => !!m.duplicateDecision) });
    seen.add([...members.map((m) => m.id)].sort().join("|"));
  }
  const bucket = (key: (j: (typeof jobs)[number]) => string | null, reason: "same_canonical_url" | "same_content") => {
    const m = new Map<string, (typeof jobs)[number][]>();
    for (const j of jobs) {
      const k = key(j);
      if (k) (m.get(k) ?? m.set(k, []).get(k)!).push(j);
    }
    for (const [k, members] of m) {
      if (members.length < 2) continue;
      const sig = members.map((x) => x.id).sort().join("|");
      if (seen.has(sig)) continue;
      seen.add(sig);
      groups.push({ reason, key: k, jobs: members.map(summary), reviewed: members.every((x) => x.duplicateDecision === "retained_distinct") });
    }
  };
  bucket((j) => j.canonicalUrl, "same_canonical_url");
  bucket((j) => j.contentHash, "same_content");
  return groups;
}
