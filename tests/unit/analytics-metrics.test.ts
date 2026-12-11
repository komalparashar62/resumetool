import { describe, it, expect } from "vitest";
import { computeAnalytics, median, metricsCsv, attemptsCsv, csvField, UNKNOWN_CHANNEL, type AnalyticsData } from "@/lib/analytics/metrics";

const job = (id: string, over: Partial<AnalyticsData["jobs"][number]> = {}) => ({ id, title: "Product Manager", companyName: "Acme", locationText: "Berlin", createdAt: "2026-01-01T00:00:00Z", analysed: true, ...over });
const attempt = (id: string, jobId: string, over: Partial<AnalyticsData["attempts"][number]> = {}) => ({
  id,
  jobId,
  attemptNo: 1,
  isPrimary: true,
  status: "applied",
  channel: "linkedin",
  appliedAt: "2026-02-01T10:00:00Z",
  appliedDateUnknown: false,
  submittedResumeVersionId: "rv1",
  createdAt: "2026-01-02T00:00:00Z",
  ...over,
});
const ev = (applicationId: string | null, jobId: string, type: string, toStatus: string | null, occurredAt: string) => ({ applicationId, jobId, type, toStatus, occurredAt });

function dataset(): AnalyticsData {
  return {
    jobs: [job("j1"), job("j2", { companyName: "Beta", title: "Data Analyst", locationText: "London" }), job("j3", { analysed: false }), job("j4", { title: "Product Lead" })],
    attempts: [
      attempt("a1", "j1", { status: "interviewing" }),
      attempt("a2", "j2", { status: "rejected", channel: "referral", appliedAt: "2026-03-05T09:00:00Z", submittedResumeVersionId: "rv2" }),
      attempt("a3", "j3", { status: "saved", appliedAt: null, channel: null, submittedResumeVersionId: null }),
      attempt("a4", "j4", { status: "applied", appliedAt: null, appliedDateUnknown: true, channel: null }),
    ],
    events: [
      ev("a1", "j1", "applied", null, "2026-02-01T10:00:00Z"),
      ev("a1", "j1", "status_change", "screening", "2026-02-03T10:00:00Z"), // 48h
      ev("a1", "j1", "status_change", "interviewing", "2026-02-10T10:00:00Z"),
      ev("a2", "j2", "applied", null, "2026-03-05T09:00:00Z"),
      ev("a2", "j2", "status_change", "rejected", "2026-03-06T09:00:00Z"), // 24h
      ev("a4", "j4", "applied", null, "2026-03-10T00:00:00Z"),
      ev("a4", "j4", "response", null, "2026-03-12T00:00:00Z"), // response with unknown applied date
    ],
    interviews: [
      { applicationId: "a1", jobId: "j1", roundType: "phone_screen", status: "completed" },
      { applicationId: null, jobId: "j1", roundType: "final", status: "scheduled" }, // maps to primary attempt
      { applicationId: "a1", jobId: "j1", roundType: "technical", status: "cancelled" },
    ],
    offers: [],
  };
}

const metric = (r: ReturnType<typeof computeAnalytics>, key: string) => [...r.metrics, ...r.conversion].find((m) => m.key === key)!;

describe("analytics metrics", () => {
  it("counts distinct attempts with numerators and denominators that agree with event history", () => {
    const r = computeAnalytics(dataset());
    expect(metric(r, "jobs_saved").numerator).toBe(4);
    expect(metric(r, "jobs_analysed")).toMatchObject({ numerator: 3, denominator: 4 });
    expect(metric(r, "attempts").numerator).toBe(4);
    expect(metric(r, "submitted").numerator).toBe(3); // a3 never applied
    expect(metric(r, "response_rate")).toMatchObject({ numerator: 3, denominator: 3, value: 1 });
    expect(metric(r, "interview_rate")).toMatchObject({ numerator: 1, denominator: 3 });
    expect(metric(r, "interview_rounds").numerator).toBe(2); // cancelled excluded
    expect(metric(r, "final_round_rate")).toMatchObject({ numerator: 1, denominator: 3 });
    expect(metric(r, "offer_rate")).toMatchObject({ numerator: 0, denominator: 3, value: 0, display: "0% (0/3)" });
    expect(metric(r, "response_to_interview")).toMatchObject({ numerator: 1, denominator: 3 });
    expect(r.outcomes.find((o) => o.outcome === "rejected")!.count).toBe(1);
    expect(r.outcomes.find((o) => o.outcome === "active")!.count).toBe(3);
    expect(r.unknowns.appliedDateUnknown).toBe(1);
  });

  it("computes the median time-to-response from known timestamps and reports unknowns", () => {
    const r = computeAnalytics(dataset());
    expect(r.latency.known).toBe(2);
    expect(r.latency.unknown).toBe(1); // a4 applied date unknown
    expect(r.latency.medianHours).toBe(36); // median(48, 24)
    expect(r.latency.medianDays).toBe(1.5);
    expect(median([5, 1, 3])).toBe(3);
    expect(median([])).toBeNull();
  });

  it("shows Unavailable for zero denominators (never 0%)", () => {
    const r = computeAnalytics({ jobs: [], attempts: [], events: [], interviews: [], offers: [] });
    const rr = metric(r, "response_rate");
    expect(rr.available).toBe(false);
    expect(rr.value).toBeNull();
    expect(rr.display).toMatch(/^Unavailable/);
    expect(metric(r, "jobs_analysed").display).toMatch(/^Unavailable/);
    expect(r.latency.medianHours).toBeNull();
    expect(r.latency.display).toMatch(/Unavailable/);
  });

  it("recalculates every metric when a filter changes", () => {
    const all = computeAnalytics(dataset());
    const byChannel = computeAnalytics(dataset(), { channel: "referral" });
    expect(metric(byChannel, "submitted").numerator).toBe(1);
    expect(metric(byChannel, "jobs_saved").numerator).toBe(1); // restricted to jobs with a matching attempt
    expect(metric(byChannel, "response_rate")).toMatchObject({ numerator: 1, denominator: 1 });
    expect(metric(byChannel, "interview_rate")).toMatchObject({ numerator: 0, denominator: 1 });
    expect(byChannel.latency.medianHours).toBe(24);
    expect(metric(all, "submitted").numerator).not.toBe(metric(byChannel, "submitted").numerator);

    expect(metric(computeAnalytics(dataset(), { role: "analyst" }), "submitted").numerator).toBe(1);
    expect(metric(computeAnalytics(dataset(), { location: "london" }), "jobs_saved").numerator).toBe(1);
    expect(metric(computeAnalytics(dataset(), { company: "acme" }), "submitted").numerator).toBe(2);
    expect(metric(computeAnalytics(dataset(), { resumeVersionId: "rv2" }), "submitted").numerator).toBe(1);
    expect(metric(computeAnalytics(dataset(), { channel: UNKNOWN_CHANNEL }), "submitted").numerator).toBe(1);
  });

  it("date cohort uses applied date and excludes unknown applied dates (counted)", () => {
    const r = computeAnalytics(dataset(), { from: "2026-03-01", to: "2026-03-31" });
    expect(metric(r, "submitted").numerator).toBe(1); // a2 only
    expect(r.unknowns.excludedFromCohortUnknownDate).toBe(1); // a4
    const none = computeAnalytics(dataset(), { from: "2027-01-01" });
    expect(metric(none, "response_rate").display).toMatch(/^Unavailable/);
    // malformed dates are ignored rather than silently filtering everything
    expect(computeAnalytics(dataset(), { from: "yesterday" }).filters.from).toBeUndefined();
  });

  it("counts a rejection recorded without prior stages as a response only when the attempt was submitted", () => {
    const d: AnalyticsData = {
      jobs: [job("j1"), job("j2")],
      attempts: [attempt("a1", "j1", { status: "rejected", appliedAt: null }), attempt("a2", "j2", { status: "rejected", appliedAt: null })],
      events: [ev("a1", "j1", "status_change", "rejected", "2026-02-02T00:00:00Z"), ev("a2", "j2", "applied", null, "2026-02-01T00:00:00Z"), ev("a2", "j2", "status_change", "rejected", "2026-02-02T00:00:00Z")],
      interviews: [],
      offers: [],
    };
    const r = computeAnalytics(d);
    expect(metric(r, "submitted").numerator).toBe(1);
    expect(metric(r, "response_rate")).toMatchObject({ numerator: 1, denominator: 1 });
    expect(r.unknowns.progressedWithoutAppliedRecord).toBe(1);
  });

  it("exports CSV with numerators/denominators and neutralises formula injection", () => {
    const r = computeAnalytics(dataset(), { role: "=cmd" });
    const csv = metricsCsv(r);
    expect(csv.split("\r\n")[0]).toBe("section,metric,label,numerator,denominator,value,display,definition");
    expect(csv).toContain("metric,response_rate,Response rate,0,0,,Unavailable (0/0)");
    expect(csv).toContain("filter,role,role,,,,'=cmd");
    expect(csv).toContain("Correlations are not causal.");
    const rows = attemptsCsv(computeAnalytics(dataset())).trim().split("\r\n");
    expect(rows.length).toBe(5);
    expect(csvField('a "b", c')).toBe('"a ""b"", c"');
    expect(csvField(-3)).toBe("-3");
  });
});
