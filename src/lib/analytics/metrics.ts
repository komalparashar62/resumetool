/**
 * Application analytics (FR-26). Pure, deterministic functions over applications (attempts), their
 * timeline events, interview rows and offers. No DB access: the service layer loads rows and calls these.
 *
 * Definitions
 * - Submitted attempt: an application attempt with an applied date, "applied date unknown" confirmation,
 *   or an "applied" event (type "applied" or a status change to "applied") in its history.
 * - Response: a submitted attempt with a later status change to screening/interviewing/offer/rejected/accepted,
 *   or a "response" event, after the applied time (any time when the applied time is unknown).
 * - Interview: a submitted attempt with at least one non-cancelled interview round or an interviewing status event.
 * - Final round: a submitted attempt with a non-cancelled interview row whose round type is "final".
 * - Offer: a submitted attempt with an offer record, offer event or offer/accepted status event.
 * - Rates = attempts with X / submitted attempts. A zero denominator is "Unavailable", never 0%.
 * Correlations shown by these metrics (e.g. by channel or resume version) are not evidence of causation.
 */

export const RESPONSE_STATUSES = ["screening", "interviewing", "offer", "rejected", "accepted"] as const;
export const TERMINAL_OUTCOMES = ["rejected", "withdrawn", "accepted", "closed"] as const;
export const UNKNOWN_CHANNEL = "__unknown";
export const NO_RESUME_VERSION = "__none";

export interface AnalyticsJob {
  id: string;
  title: string;
  companyName: string | null;
  locationText: string | null;
  createdAt: string;
  analysed: boolean;
}
export interface AnalyticsAttempt {
  id: string;
  jobId: string;
  attemptNo: number;
  isPrimary: boolean;
  status: string;
  channel: string | null;
  appliedAt: string | null;
  appliedDateUnknown: boolean;
  submittedResumeVersionId: string | null;
  createdAt: string;
}
export interface AnalyticsEvent {
  applicationId: string | null;
  jobId: string | null;
  type: string;
  toStatus: string | null;
  occurredAt: string;
}
export interface AnalyticsInterview {
  applicationId: string | null;
  jobId: string;
  roundType: string | null;
  status: string;
}
export interface AnalyticsOffer {
  applicationId: string | null;
  jobId: string | null;
}
export interface AnalyticsData {
  jobs: AnalyticsJob[];
  attempts: AnalyticsAttempt[];
  events: AnalyticsEvent[];
  interviews: AnalyticsInterview[];
  offers: AnalyticsOffer[];
}

export interface AnalyticsFilters {
  from?: string | null; // applied-date cohort start (YYYY-MM-DD, inclusive)
  to?: string | null; // applied-date cohort end (YYYY-MM-DD, inclusive)
  role?: string | null; // job title contains
  location?: string | null; // job location contains
  channel?: string | null; // exact channel, or UNKNOWN_CHANNEL
  resumeVersionId?: string | null; // submitted resume version id, or NO_RESUME_VERSION
  company?: string | null; // company name (case-insensitive exact)
}

export const FILTER_KEYS = ["from", "to", "role", "location", "channel", "resumeVersionId", "company"] as const;

export interface Metric {
  key: string;
  label: string;
  numerator: number;
  /** null for plain counts; a number for rates (0 → unavailable). */
  denominator: number | null;
  /** Rate in [0,1]; null for counts or when the denominator is zero. */
  value: number | null;
  available: boolean;
  display: string;
  definition: string;
}

export interface AttemptFacts {
  attemptId: string;
  jobId: string;
  jobTitle: string;
  companyName: string | null;
  locationText: string | null;
  attemptNo: number;
  channel: string | null;
  submittedResumeVersionId: string | null;
  status: string;
  submitted: boolean;
  appliedTime: string | null; // known applied instant, null if unknown
  responded: boolean;
  firstResponseAt: string | null;
  latencyHours: number | null;
  interviewed: boolean;
  interviewRounds: number;
  finalRound: boolean;
  offered: boolean;
  accepted: boolean;
  outcome: string; // terminal status or "active"
}

export interface AnalyticsResult {
  filters: AnalyticsFilters;
  metrics: Metric[];
  conversion: Metric[];
  latency: { medianHours: number | null; medianDays: number | null; known: number; unknown: number; display: string };
  outcomes: { outcome: string; count: number }[];
  unknowns: { appliedDateUnknown: number; excludedFromCohortUnknownDate: number; progressedWithoutAppliedRecord: number; channelUnknown: number };
  attempts: AttemptFacts[];
  notes: string[];
}

const lc = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Ratio metric. Zero denominator → unavailable (never 0%). */
export function rate(key: string, label: string, numerator: number, denominator: number, definition: string): Metric {
  const available = denominator > 0;
  const value = available ? numerator / denominator : null;
  return {
    key,
    label,
    numerator,
    denominator,
    value,
    available,
    display: available ? `${formatPercent(value!)} (${numerator}/${denominator})` : `Unavailable (${numerator}/0)`,
    definition,
  };
}

export function count(key: string, label: string, n: number, definition: string): Metric {
  return { key, label, numerator: n, denominator: null, value: null, available: true, display: String(n), definition };
}

export function formatPercent(v: number): string {
  const p = v * 100;
  return `${Number.isInteger(p) ? p : p.toFixed(1)}%`;
}

function dateOf(iso: string): string {
  return iso.slice(0, 10);
}

function inRange(date: string, from?: string | null, to?: string | null) {
  if (from && date < from) return false;
  if (to && date > to) return false;
  return true;
}

function jobMatches(job: AnalyticsJob, f: AnalyticsFilters) {
  if (f.role && !lc(job.title).includes(lc(f.role))) return false;
  if (f.location && !lc(job.locationText).includes(lc(f.location))) return false;
  if (f.company && lc(job.companyName) !== lc(f.company)) return false;
  return true;
}

function attemptAttrMatches(a: AnalyticsAttempt, f: AnalyticsFilters) {
  if (f.channel) {
    if (f.channel === UNKNOWN_CHANNEL ? !!a.channel : a.channel !== f.channel) return false;
  }
  if (f.resumeVersionId) {
    if (f.resumeVersionId === NO_RESUME_VERSION ? !!a.submittedResumeVersionId : a.submittedResumeVersionId !== f.resumeVersionId) return false;
  }
  return true;
}

/** Derive per-attempt facts from the raw history. Events/interviews/offers without an application id map to the job's primary attempt. */
export function deriveAttemptFacts(data: AnalyticsData): AttemptFacts[] {
  const jobsById = new Map(data.jobs.map((j) => [j.id, j]));
  const primaryByJob = new Map<string, AnalyticsAttempt>();
  for (const a of [...data.attempts].sort((x, y) => Number(y.isPrimary) - Number(x.isPrimary) || x.attemptNo - y.attemptNo)) {
    if (!primaryByJob.has(a.jobId)) primaryByJob.set(a.jobId, a);
  }
  const attemptIds = new Set(data.attempts.map((a) => a.id));
  const owner = (applicationId: string | null, jobId: string | null) => {
    if (applicationId && attemptIds.has(applicationId)) return applicationId;
    return jobId ? (primaryByJob.get(jobId)?.id ?? null) : null;
  };
  const group = <T>(rows: T[], key: (r: T) => string | null) => {
    const m = new Map<string, T[]>();
    for (const r of rows) {
      const k = key(r);
      if (!k) continue;
      (m.get(k) ?? m.set(k, []).get(k)!).push(r);
    }
    return m;
  };
  const evByApp = group(data.events, (e) => owner(e.applicationId, e.jobId));
  const ivByApp = group(data.interviews, (i) => owner(i.applicationId, i.jobId));
  const ofByApp = group(data.offers, (o) => owner(o.applicationId, o.jobId));

  return data.attempts.map((a) => {
    const job = jobsById.get(a.jobId);
    const events = [...(evByApp.get(a.id) ?? [])].sort((x, y) => x.occurredAt.localeCompare(y.occurredAt));
    const isStatusEv = (e: AnalyticsEvent) => e.type === "status_change" || e.type === "reopen";
    const appliedEvents = events.filter((e) => e.type === "applied" || (isStatusEv(e) && e.toStatus === "applied"));
    const submitted = !!a.appliedAt || a.appliedDateUnknown || appliedEvents.length > 0;
    const appliedTime = a.appliedDateUnknown ? null : (a.appliedAt ?? appliedEvents[0]?.occurredAt ?? null);
    const responseEvents = events.filter(
      (e) => (e.type === "response" || (isStatusEv(e) && (RESPONSE_STATUSES as readonly string[]).includes(e.toStatus ?? ""))) && (!appliedTime || e.occurredAt >= appliedTime),
    );
    const statusResponded = (RESPONSE_STATUSES as readonly string[]).includes(a.status);
    const responded = submitted && (responseEvents.length > 0 || statusResponded);
    const firstResponseAt = responded ? (responseEvents[0]?.occurredAt ?? null) : null;
    const latencyHours = responded && appliedTime && firstResponseAt ? Math.max(0, (Date.parse(firstResponseAt) - Date.parse(appliedTime)) / 3600_000) : null;
    const rounds = (ivByApp.get(a.id) ?? []).filter((i) => i.status !== "cancelled");
    const interviewEvent = events.some((e) => isStatusEv(e) && e.toStatus === "interviewing");
    const interviewed = rounds.length > 0 || interviewEvent || a.status === "interviewing";
    const finalRound = rounds.some((i) => lc(i.roundType) === "final");
    const offerEvent = events.some((e) => e.type === "offer" || (isStatusEv(e) && (e.toStatus === "offer" || e.toStatus === "accepted")));
    const offered = (ofByApp.get(a.id)?.length ?? 0) > 0 || offerEvent || a.status === "offer" || a.status === "accepted";
    const accepted = a.status === "accepted" || events.some((e) => isStatusEv(e) && e.toStatus === "accepted");
    return {
      attemptId: a.id,
      jobId: a.jobId,
      jobTitle: job?.title ?? "(unknown job)",
      companyName: job?.companyName ?? null,
      locationText: job?.locationText ?? null,
      attemptNo: a.attemptNo,
      channel: a.channel,
      submittedResumeVersionId: a.submittedResumeVersionId,
      status: a.status,
      submitted,
      appliedTime,
      responded,
      firstResponseAt,
      latencyHours,
      interviewed,
      interviewRounds: rounds.length,
      finalRound,
      offered,
      accepted,
      outcome: (TERMINAL_OUTCOMES as readonly string[]).includes(a.status) ? a.status : "active",
    };
  });
}

/** Normalise raw filter input: trims, drops empties and malformed dates. */
export function normalizeFilters(raw: Record<string, unknown>): AnalyticsFilters {
  const out: AnalyticsFilters = {};
  for (const k of FILTER_KEYS) {
    const v = raw[k];
    if (typeof v !== "string" || !v.trim()) continue;
    const t = v.trim();
    if ((k === "from" || k === "to") && !/^\d{4}-\d{2}-\d{2}$/.test(t)) continue;
    out[k] = t.slice(0, 200);
  }
  return out;
}

/** Compute every metric for the given filters. Changing any filter recalculates everything from the same history. */
export function computeAnalytics(data: AnalyticsData, rawFilters: AnalyticsFilters = {}): AnalyticsResult {
  const filters = normalizeFilters(rawFilters as Record<string, unknown>);
  const dateFilter = !!(filters.from || filters.to);
  const attemptFilter = !!(filters.channel || filters.resumeVersionId);
  const jobsById = new Map(data.jobs.map((j) => [j.id, j]));
  const allFacts = deriveAttemptFacts(data);
  const attemptById = new Map(data.attempts.map((a) => [a.id, a]));

  let excludedUnknownDate = 0;
  const facts = allFacts.filter((f) => {
    const job = jobsById.get(f.jobId);
    const a = attemptById.get(f.attemptId)!;
    if (!job || !jobMatches(job, filters) || !attemptAttrMatches(a, filters)) return false;
    if (dateFilter) {
      if (!f.appliedTime) {
        if (f.submitted) excludedUnknownDate++;
        return false;
      }
      if (!inRange(dateOf(f.appliedTime), filters.from, filters.to)) return false;
    }
    return true;
  });

  const jobIdsWithAttempts = new Set(facts.map((f) => f.jobId));
  const jobs = data.jobs.filter((j) => {
    if (!jobMatches(j, filters)) return false;
    if (attemptFilter && !jobIdsWithAttempts.has(j.id)) return false;
    if (dateFilter && !inRange(dateOf(j.createdAt), filters.from, filters.to)) return false;
    return true;
  });

  const submitted = facts.filter((f) => f.submitted);
  const responded = submitted.filter((f) => f.responded);
  const interviewed = submitted.filter((f) => f.interviewed);
  const finals = submitted.filter((f) => f.finalRound);
  const offered = submitted.filter((f) => f.offered);
  const accepted = submitted.filter((f) => f.accepted);
  const S = submitted.length;

  const metrics: Metric[] = [
    count("jobs_saved", "Jobs saved", jobs.length, dateFilter ? "Saved jobs matching the filters, created within the date range." : "Saved jobs matching the filters."),
    rate("jobs_analysed", "Jobs analysed", jobs.filter((j) => j.analysed).length, jobs.length, "Jobs with at least one saved analysis / jobs saved."),
    count("attempts", "Application attempts (records)", facts.length, "Distinct application attempts matching the filters, submitted or not."),
    count("submitted", "Applications submitted", S, "Distinct attempts confirmed as applied (applied date, 'date unknown' confirmation or applied event)."),
    rate("response_rate", "Response rate", responded.length, S, "Submitted attempts with a later screening/interview/offer/rejection status or a response event / submitted attempts."),
    rate("interview_rate", "Interview rate", interviewed.length, S, "Submitted attempts with an interview round or interviewing status / submitted attempts."),
    count("interview_rounds", "Interview rounds recorded", submitted.reduce((s, f) => s + f.interviewRounds, 0), "Non-cancelled interview rounds linked to submitted attempts."),
    rate("final_round_rate", "Final-round rate", finals.length, S, "Submitted attempts with a round of type 'final' / submitted attempts."),
    rate("offer_rate", "Offer rate", offered.length, S, "Submitted attempts with an offer (record, event or status) / submitted attempts."),
    rate("acceptance_rate", "Accepted", accepted.length, S, "Submitted attempts with status accepted / submitted attempts."),
  ];

  const conversion: Metric[] = [
    rate("applied_to_response", "Applied → Response", responded.length, S, "Responded / submitted."),
    rate("response_to_interview", "Response → Interview", responded.filter((f) => f.interviewed).length, responded.length, "Responded and interviewed / responded."),
    rate("interview_to_final", "Interview → Final round", interviewed.filter((f) => f.finalRound).length, interviewed.length, "Interviewed and reached a final round / interviewed."),
    rate("interview_to_offer", "Interview → Offer", interviewed.filter((f) => f.offered).length, interviewed.length, "Interviewed and offered / interviewed."),
    rate("offer_to_accepted", "Offer → Accepted", offered.filter((f) => f.accepted).length, offered.length, "Accepted / offered."),
  ];

  const latencies = responded.map((f) => f.latencyHours).filter((h): h is number => h !== null);
  const med = median(latencies);
  const latency = {
    medianHours: med,
    medianDays: med === null ? null : Math.round((med / 24) * 10) / 10,
    known: latencies.length,
    unknown: responded.length - latencies.length,
    display: med === null ? "Unavailable (no responses with known applied and response times)" : `${Math.round((med / 24) * 10) / 10} days (median of ${latencies.length} known; ${responded.length - latencies.length} unknown)`,
  };

  const outcomeCounts = new Map<string, number>();
  for (const f of facts) outcomeCounts.set(f.outcome, (outcomeCounts.get(f.outcome) ?? 0) + 1);
  const outcomes = ["active", ...TERMINAL_OUTCOMES].map((o) => ({ outcome: o, count: outcomeCounts.get(o) ?? 0 }));

  const notes = [
    "Counts are distinct application attempts. Rates use submitted attempts as the denominator; a zero denominator is shown as Unavailable.",
    "Differences between channels, resume versions or companies are correlations in your own data, not evidence that one caused a better outcome.",
  ];
  if (dateFilter) notes.push("The date cohort uses the applied date; attempts with an unknown applied date are excluded from a dated cohort. Jobs saved/analysed use the job's creation date.");
  if (attemptFilter) notes.push("Channel and resume-version filters restrict jobs saved/analysed to jobs with a matching attempt.");

  return {
    filters,
    metrics,
    conversion,
    latency,
    outcomes,
    unknowns: {
      appliedDateUnknown: submitted.filter((f) => !f.appliedTime).length,
      excludedFromCohortUnknownDate: excludedUnknownDate,
      progressedWithoutAppliedRecord: facts.filter((f) => !f.submitted && ((RESPONSE_STATUSES as readonly string[]).includes(f.status) || f.interviewRounds > 0 || f.offered)).length,
      channelUnknown: submitted.filter((f) => !f.channel).length,
    },
    attempts: facts,
    notes,
  };
}

/** Escape a CSV field (RFC 4180) and neutralise spreadsheet formula injection. */
export function csvField(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: unknown[][]): string {
  return rows.map((r) => r.map(csvField).join(",")).join("\r\n") + "\r\n";
}

/** CSV of every metric with numerator/denominator, plus the active filters. */
export function metricsCsv(result: AnalyticsResult): string {
  const rows: unknown[][] = [["section", "metric", "label", "numerator", "denominator", "value", "display", "definition"]];
  for (const m of result.metrics) rows.push(["metric", m.key, m.label, m.numerator, m.denominator ?? "", m.value === null ? "" : m.value.toFixed(4), m.display, m.definition]);
  for (const m of result.conversion) rows.push(["conversion", m.key, m.label, m.numerator, m.denominator ?? "", m.value === null ? "" : m.value.toFixed(4), m.display, m.definition]);
  rows.push(["latency", "median_time_to_response_hours", "Median time to response (hours)", result.latency.known, result.latency.known + result.latency.unknown, result.latency.medianHours === null ? "" : result.latency.medianHours.toFixed(2), result.latency.display, "Median of known applied→first response intervals"]);
  for (const o of result.outcomes) rows.push(["outcome", o.outcome, o.outcome, o.count, "", "", String(o.count), "Attempts by current outcome"]);
  for (const [k, v] of Object.entries(result.unknowns)) rows.push(["unknowns", k, k, v, "", "", String(v), "Records with missing data"]);
  for (const [k, v] of Object.entries(result.filters)) rows.push(["filter", k, k, "", "", "", String(v), "Active filter"]);
  rows.push(["note", "causality", "", "", "", "", "Correlations are not causal.", ""]);
  return toCsv(rows);
}

/** CSV with one row per application attempt (the facts behind every metric). */
export function attemptsCsv(result: AnalyticsResult): string {
  const rows: unknown[][] = [["attempt_id", "job_title", "company", "location", "attempt_no", "channel", "submitted_resume_version_id", "status", "submitted", "applied_at_utc", "responded", "first_response_at_utc", "latency_hours", "interviewed", "interview_rounds", "final_round", "offered", "accepted", "outcome"]];
  for (const f of result.attempts) {
    rows.push([f.attemptId, f.jobTitle, f.companyName, f.locationText, f.attemptNo, f.channel ?? "unknown", f.submittedResumeVersionId, f.status, f.submitted, f.appliedTime ?? "unknown", f.responded, f.firstResponseAt ?? "", f.latencyHours === null ? "" : f.latencyHours.toFixed(2), f.interviewed, f.interviewRounds, f.finalRound, f.offered, f.accepted, f.outcome]);
  }
  return toCsv(rows);
}
