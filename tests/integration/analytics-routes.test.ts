import { describe, it, expect, beforeAll } from "vitest";
import { createTestUser, actAs, callRoute } from "../helpers";
import { seedAnalysis, seedJob, seedResumeExport } from "./tracker-seed";
import { GET as analyticsGET } from "@/app/api/analytics/route";
import { GET as exportGET } from "@/app/api/analytics/export/route";
import { GET as filtersGET, POST as filtersPOST } from "@/app/api/analytics/filters/route";
import { DELETE as filterDELETE } from "@/app/api/analytics/filters/[id]/route";
import { GET as workspaceGET } from "@/app/api/jobs/[id]/application/route";
import { POST as appliedPOST } from "@/app/api/applications/[id]/applied/route";
import { POST as statusPOST } from "@/app/api/jobs/[id]/status/route";
import { POST as ivPOST } from "@/app/api/interviews/route";
import { POST as eventsPOST } from "@/app/api/jobs/[id]/application/events/route";

let me: ReturnType<typeof createTestUser>;
let other: ReturnType<typeof createTestUser>;
let rvId: string;

const metric = (data: any, key: string) => [...data.result.metrics, ...data.result.conversion].find((m: any) => m.key === key);

async function appIdFor(jobId: string) {
  return (await callRoute(workspaceGET as any, { params: { id: jobId } })).data.applications[0].id as string;
}

beforeAll(async () => {
  me = createTestUser("Analyst");
  other = createTestUser("Other");
  actAs(me.token);
  // Job 1: applied via LinkedIn with an export, then screening → interview (final round)
  const j1 = seedJob(me.user.id, { title: "Product Manager", companyName: "Acme", locationText: "Berlin" });
  seedAnalysis(me.user.id, j1.jobId, j1.jdVersionId);
  const ex = seedResumeExport(me.user.id, j1.jobId);
  rvId = ex.resumeVersionId;
  await callRoute(appliedPOST as any, { params: { id: await appIdFor(j1.jobId) }, body: { channel: "linkedin", appliedAtLocal: "2026-02-01T10:00", timezone: "UTC", exportId: ex.exportId } });
  await callRoute(statusPOST as any, { params: { id: j1.jobId }, body: { status: "screening", occurredAtLocal: "2026-02-03T10:00", timezone: "UTC" } });
  await callRoute(ivPOST as any, { body: { jobId: j1.jobId, roundName: "Final", roundType: "final", scheduledLocal: "2026-02-20T10:00", timezone: "UTC", setStatusInterviewing: true } });
  // Job 2: referral, rejected a day later
  const j2 = seedJob(me.user.id, { title: "Data Analyst", companyName: "Beta", locationText: "London" });
  await callRoute(appliedPOST as any, { params: { id: await appIdFor(j2.jobId) }, body: { channel: "referral", appliedAtLocal: "2026-03-05T09:00", timezone: "UTC" } });
  await callRoute(statusPOST as any, { params: { id: j2.jobId }, body: { status: "rejected", occurredAtLocal: "2026-03-06T09:00", timezone: "UTC" } });
  // Job 3: saved only
  seedJob(me.user.id, { title: "Product Lead", companyName: "Acme" });
  // Job 4: applied, date unknown; response event
  const j4 = seedJob(me.user.id, { title: "Product Owner", companyName: "Gamma" });
  await callRoute(appliedPOST as any, { params: { id: await appIdFor(j4.jobId) }, body: { channel: "email", dateUnknown: true } });
  await callRoute(eventsPOST as any, { params: { id: j4.jobId }, body: { type: "response", text: "Acknowledged" } });
});

describe("analytics routes (FR-26)", () => {
  it("returns deterministic counts with denominators that agree with the recorded history", async () => {
    const r = await callRoute(analyticsGET as any);
    expect(r.status).toBe(200);
    expect(metric(r.data, "jobs_saved").numerator).toBe(4);
    expect(metric(r.data, "jobs_analysed")).toMatchObject({ numerator: 1, denominator: 4 });
    expect(metric(r.data, "submitted").numerator).toBe(3);
    expect(metric(r.data, "response_rate")).toMatchObject({ numerator: 3, denominator: 3 });
    expect(metric(r.data, "interview_rate")).toMatchObject({ numerator: 1, denominator: 3 });
    expect(metric(r.data, "final_round_rate")).toMatchObject({ numerator: 1, denominator: 3 });
    expect(metric(r.data, "offer_rate")).toMatchObject({ numerator: 0, denominator: 3 });
    expect(r.data.result.latency).toMatchObject({ known: 2, unknown: 1, medianHours: 36 });
    expect(r.data.options.channels).toEqual(["email", "linkedin", "referral"]);
    expect(r.data.options.resumeVersions.map((v: any) => v.id)).toEqual([rvId]);
    expect(r.data.result.notes.join(" ")).toMatch(/not evidence that one caused/);
  });

  it("recalculates all metrics when filters change and shows Unavailable for empty cohorts", async () => {
    const byChannel = await callRoute(analyticsGET as any, { url: "/api/analytics?channel=referral" });
    expect(metric(byChannel.data, "submitted").numerator).toBe(1);
    expect(metric(byChannel.data, "jobs_saved").numerator).toBe(1);
    expect(byChannel.data.result.latency.medianHours).toBe(24);
    const byVersion = await callRoute(analyticsGET as any, { url: `/api/analytics?resumeVersionId=${rvId}` });
    expect(metric(byVersion.data, "interview_rate")).toMatchObject({ numerator: 1, denominator: 1 });
    const byCompany = await callRoute(analyticsGET as any, { url: "/api/analytics?company=Acme&role=product" });
    expect(metric(byCompany.data, "jobs_saved").numerator).toBe(2);
    expect(metric(byCompany.data, "submitted").numerator).toBe(1);
    const cohort = await callRoute(analyticsGET as any, { url: "/api/analytics?from=2026-03-01&to=2026-03-31" });
    expect(metric(cohort.data, "submitted").numerator).toBe(1);
    expect(cohort.data.result.unknowns.excludedFromCohortUnknownDate).toBe(1);
    const empty = await callRoute(analyticsGET as any, { url: "/api/analytics?location=Tokyo" });
    expect(metric(empty.data, "response_rate").display).toMatch(/^Unavailable/);
  });

  it("exports CSV (metrics and per-attempt) respecting filters", async () => {
    const r = await callRoute(exportGET as any, { url: "/api/analytics/export?channel=linkedin" });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("text/csv");
    expect(r.headers.get("content-disposition")).toContain("attachment");
    expect(r.data).toContain("metric,submitted,Applications submitted,1,,");
    expect(r.data).toContain("filter,channel,channel,,,,linkedin");
    const a = await callRoute(exportGET as any, { url: "/api/analytics/export?kind=attempts" });
    expect(a.data.trim().split("\r\n")).toHaveLength(4); // header + 3 attempt records (job 3 has none yet)
  });

  it("saves, lists and deletes filters; other users get 404 and see none of this data", async () => {
    const s = await callRoute(filtersPOST as any, { body: { name: "Referrals", filters: { channel: "referral", bogus: 1, from: "not-a-date" } } });
    expect(s.status).toBe(200);
    expect(s.data.filter.filters).toEqual({ channel: "referral" });
    expect((await callRoute(filtersGET as any)).data.filters).toHaveLength(1);
    actAs(other.token);
    expect((await callRoute(filtersGET as any)).data.filters).toHaveLength(0);
    expect((await callRoute(filterDELETE as any, { params: { id: s.data.filter.id } })).status).toBe(404);
    const theirs = await callRoute(analyticsGET as any);
    expect(metric(theirs.data, "jobs_saved").numerator).toBe(0);
    actAs(me.token);
    expect((await callRoute(filterDELETE as any, { params: { id: s.data.filter.id } })).status).toBe(200);
    const bad = await callRoute(filtersPOST as any, { body: { name: "", filters: {} } });
    expect(bad.status).toBe(400);
  });
});
