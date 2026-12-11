import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createTestUser, actAs, callRoute, db, schema } from "../helpers";
import { eq } from "drizzle-orm";
import { newId, nowIso } from "@/lib/util";

const sendMail = vi.fn(async () => ({ messageId: "test-message" }));
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail }) } }));

import * as discoverRoute from "@/app/api/discover/route";
import * as discoverIdRoute from "@/app/api/discover/[id]/route";
import * as checkRoute from "@/app/api/discover/[id]/check/route";
import * as manualRoute from "@/app/api/discover/manual/route";
import * as viewedRoute from "@/app/api/discover/viewed/route";
import * as savedRoute from "@/app/api/saved-searches/route";
import * as savedIdRoute from "@/app/api/saved-searches/[id]/route";
import * as runRoute from "@/app/api/saved-searches/[id]/run/route";
import * as schedulerRoute from "@/app/api/scheduler/route";
import * as smtpRoute from "@/app/api/integrations/smtp/route";
import { runDueWork } from "@/lib/services/scheduler";

const greenhouse = {
  jobs: [
    { id: 1, title: "Backend Engineer", absolute_url: "https://boards.greenhouse.io/acme/jobs/1", updated_at: "2026-12-01T00:00:00Z", location: { name: "London, UK" }, content: "&lt;p&gt;Build payment APIs in Go.&lt;/p&gt;" },
    { id: 2, title: "Office Manager", absolute_url: "https://boards.greenhouse.io/acme/jobs/2", updated_at: "2026-12-01T00:00:00Z", location: { name: "London, UK" }, content: "&lt;p&gt;Run the office.&lt;/p&gt;" },
  ],
};
function stubFetch(handler: (url: string) => { status: number; body: unknown; contentType?: string }) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const r = handler(url);
    const isText = typeof r.body === "string";
    return new Response(isText ? (r.body as string) : JSON.stringify(r.body), { status: r.status, headers: { "content-type": r.contentType ?? (isText ? "text/html" : "application/json") } });
  });
}
function insertJob(userId: string, title = "Saved Job") {
  const id = newId();
  db().insert(schema.jobs).values({ id, userId, title, companyName: "Acme", createdAt: nowIso(), updatedAt: nowIso() }).run();
  return id;
}

describe("discovery (FR-24)", () => {
  const a = createTestUser("Alice");
  const b = createTestUser("Bob");
  beforeAll(() => actAs(a.token));
  afterEach(() => {
    vi.restoreAllMocks();
    actAs(a.token);
  });

  it("web search results (fixture provider) are stored as snippet_unverified and never shown as live", async () => {
    const r = await callRoute(discoverRoute.POST as any, { body: { query: "data engineer", sources: ["web_search"], filters: {} } });
    expect(r.status).toBe(200);
    expect(r.data.inserted).toBeGreaterThan(0);
    for (const j of r.data.results) {
      expect(j.postingStatus).toBe("snippet_unverified");
      expect(j.isFixture).toBe(true);
      expect(j.source).toBe("web_search");
    }
    // Checking a fixture result never upgrades it to "active".
    const c = await callRoute(checkRoute.POST as any, { params: { id: r.data.results[0].id } });
    expect(c.status).toBe(200);
    expect(c.data.job.postingStatus).toBe("snippet_unverified");
    const list = await callRoute(discoverRoute.GET as any, { url: "/api/discover?status=active" });
    expect(list.data.jobs.filter((j: any) => j.source === "web_search")).toHaveLength(0);
  });

  it("employer board search filters by query, dedups on re-run and reports per-source errors (partial success)", async () => {
    stubFetch((url) => (url.startsWith("https://boards-api.greenhouse.io/v1/boards/acme/") ? { status: 200, body: greenhouse } : { status: 404, body: {} }));
    const input = { query: "engineer", sources: ["greenhouse", "adzuna"], boardTokens: [{ provider: "greenhouse", token: "acme" }], filters: { country: "gb" } };
    const r1 = await callRoute(discoverRoute.POST as any, { body: input });
    expect(r1.status).toBe(200);
    expect(r1.data.inserted).toBe(1);
    expect(r1.data.results[0]).toMatchObject({ title: "Backend Engineer", postingStatus: "active", company: "acme", canonicalUrl: "https://boards.greenhouse.io/acme/jobs/1" });
    expect(r1.data.results[0].lastCheckedAt).toBeTruthy();
    expect(r1.data.errors).toEqual([expect.objectContaining({ source: "adzuna", code: "provider_not_configured" })]);
    const r2 = await callRoute(discoverRoute.POST as any, { body: input });
    expect(r2.data.inserted).toBe(0);
    expect(r2.data.refreshed).toBe(1);
    const rows = db().select().from(schema.discoveredJobs).where(eq(schema.discoveredJobs.userId, a.user.id)).all();
    expect(rows.filter((x) => x.canonicalUrl === "https://boards.greenhouse.io/acme/jobs/1")).toHaveLength(1);
  });

  it("validates input", async () => {
    const r = await callRoute(discoverRoute.POST as any, { body: { query: "x", sources: [] } });
    expect(r.status).toBe(400);
    const bad = await callRoute(discoverRoute.POST as any, { body: { query: "x", sources: ["lever"], boardTokens: [{ provider: "lever", token: "../evil" }] } });
    expect(bad.status).toBe(400);
  });

  it("check posting classifies expired (404) and inaccessible (403); restricted platforms are never fetched", async () => {
    process.env.CAREEROS_SKIP_DNS_CHECK = "1";
    const m1 = await callRoute(manualRoute.POST as any, { body: { url: "https://careers.example.net/jobs/42", text: "Senior Analyst\nWe are hiring an analyst. Visa sponsorship is not available.", title: "Senior Analyst", company: "Example" } });
    expect(m1.status).toBe(200);
    expect(m1.data.job.source).toBe("manual");
    expect(m1.data.job.sponsorship).toBe("no");
    const id = m1.data.job.id;
    let spy = stubFetch(() => ({ status: 404, body: "Not found" }));
    let c = await callRoute(checkRoute.POST as any, { params: { id } });
    expect(c.data.job.postingStatus).toBe("expired");
    expect(c.data.job.lastCheckedAt).toBeTruthy();
    spy.mockRestore();
    spy = stubFetch(() => ({ status: 403, body: "Forbidden" }));
    c = await callRoute(checkRoute.POST as any, { params: { id } });
    expect(c.data.job.postingStatus).toBe("inaccessible");
    spy.mockRestore();
    spy = stubFetch(() => ({ status: 200, body: "<html><body><main><h1>Senior Analyst</h1><p>Apply now. Responsibilities include analysis and reporting for our growing team in London and beyond.</p></main></body></html>" }));
    c = await callRoute(checkRoute.POST as any, { params: { id } });
    expect(c.data.job.postingStatus).toBe("active");
    spy.mockRestore();
    const li = await callRoute(manualRoute.POST as any, { body: { url: "https://www.linkedin.com/jobs/view/123", title: "Some role" } });
    expect(li.status).toBe(200);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    c = await callRoute(checkRoute.POST as any, { params: { id: li.data.job.id } });
    expect(c.data.job.postingStatus).toBe("inaccessible");
    expect(fetchSpy).not.toHaveBeenCalled();
    delete process.env.CAREEROS_SKIP_DNS_CHECK;
    // Duplicate manual add returns the existing row
    const dup = await callRoute(manualRoute.POST as any, { body: { url: "https://careers.example.net/jobs/42?utm_source=mail", title: "Senior Analyst" } });
    expect(dup.data.duplicate).toBe(true);
    expect(dup.data.job.id).toBe(id);
  });

  it("save to jobs: uses the intake route when present, then links savedJobId; other users get 404", async () => {
    const m = await callRoute(manualRoute.POST as any, { body: { text: "Platform Engineer\nWe build platforms with Kubernetes and Terraform for our customers worldwide. ".repeat(3), title: "Platform Engineer", company: "Initech", location: "Remote" } });
    expect(m.status).toBe(200);
    const d = m.data.job;
    let jobId: string | null = null;
    const jobsRoutePath = path.join(process.cwd(), "src/app/api/jobs/route.ts");
    if (fs.existsSync(jobsRoutePath)) {
      const mod = await import(/* @vite-ignore */ jobsRoutePath).catch(() => null);
      if (mod?.POST) {
        const r = await callRoute(mod.POST as any, { body: { url: d.sourceUrl || undefined, text: d.description, title: d.title, company: d.company, location: d.location } });
        if (r.status < 300) jobId = r.data?.job?.id ?? r.data?.id ?? null;
      }
    }
    if (!jobId) jobId = insertJob(a.user.id, d.title);
    const p = await callRoute(discoverIdRoute.PATCH as any, { params: { id: d.id }, body: { savedJobId: jobId } });
    expect(p.status).toBe(200);
    expect(p.data.job.savedJobId).toBe(jobId);
    expect(p.data.job.isNew).toBe(false);
    // Cannot link someone else's job
    const otherJob = insertJob(b.user.id);
    const bad = await callRoute(discoverIdRoute.PATCH as any, { params: { id: d.id }, body: { savedJobId: otherJob } });
    expect(bad.status).toBe(404);
    actAs(b.token);
    expect((await callRoute(discoverIdRoute.GET as any, { params: { id: d.id } })).status).toBe(404);
    expect((await callRoute(checkRoute.POST as any, { params: { id: d.id } })).status).toBe(404);
    expect((await callRoute(discoverRoute.GET as any)).data.jobs).toHaveLength(0);
  });

  it("saved search: manual run, scheduler disabled until opted in, runs after opt-in, errors recorded; new flags cleared when viewed", async () => {
    let calls = 0;
    stubFetch((url) => {
      if (url.includes("/boards/acme/")) {
        calls++;
        return { status: 200, body: greenhouse };
      }
      return { status: 404, body: {} };
    });
    const created = await callRoute(savedRoute.POST as any, { body: { name: "Acme eng", query: "engineer", sources: ["greenhouse"], boardTokens: [{ provider: "greenhouse", token: "acme" }, { provider: "greenhouse", token: "gone" }], cadence: "daily", schedulerEnabled: true, emailAlerts: true } });
    expect(created.status).toBe(200);
    const sid = created.data.search.id;

    // Manual run works regardless of scheduler opt-in; partial failure recorded.
    const run = await callRoute(runRoute.POST as any, { params: { id: sid } });
    expect(run.status).toBe(200);
    expect(run.data.status).toBe("partial");
    expect(run.data.error).toMatch(/gone/);
    expect(run.data.search.lastRunAt).toBeTruthy();
    expect(run.data.search.lastError).toMatch(/gone/);
    expect(run.data.alert.sent).toBe(false); // no global opt-in / SMTP
    expect(sendMail).not.toHaveBeenCalled();

    // Scheduler: per-search enabled but global opt-in off → nothing runs.
    db().update(schema.savedSearches).set({ nextRunAt: "2000-01-01T00:00:00.000Z" }).where(eq(schema.savedSearches.id, sid)).run();
    const before = calls;
    const s1 = await runDueWork(new Date());
    expect(s1.savedSearches.filter((x) => x.searchId === sid)).toHaveLength(0);
    expect(calls).toBe(before);
    const st0 = await callRoute(schedulerRoute.GET as any);
    expect(st0.data.note).toMatch(/only runs while CareerOS is running/);
    expect(st0.data.optIns.schedulerOptIn).toBe(false);
    expect(st0.data.searches.find((x: any) => x.id === sid).nextRunAt).toBeNull();

    // Opt in globally + configure SMTP + email alerts opt-in.
    await callRoute(smtpRoute.PUT as any, { method: "PUT", body: { host: "smtp.example.com", port: 587, secure: false, user: "me", from: "careeros@example.com", password: "pw-123456" } });
    const st1 = await callRoute(schedulerRoute.PATCH as any, { method: "PATCH", body: { schedulerOptIn: true, emailAlertsOptIn: true } });
    expect(st1.data.optIns.schedulerOptIn).toBe(true);
    // A new job appears on the board so the run has a new match to alert on.
    greenhouse.jobs.push({ id: 3, title: "Staff Engineer", absolute_url: "https://boards.greenhouse.io/acme/jobs/3", updated_at: "2026-12-05T00:00:00Z", location: { name: "London, UK" }, content: "&lt;p&gt;Lead things.&lt;/p&gt;" });
    const s2 = await runDueWork(new Date(Date.now() + 2 * 86400_000));
    const mine = s2.savedSearches.find((x) => x.searchId === sid)!;
    expect(mine.status).toBe("partial");
    expect(mine.error).toMatch(/gone/);
    expect(sendMail).toHaveBeenCalledTimes(1);
    const runs = db().select().from(schema.scheduledRuns).where(eq(schema.scheduledRuns.refId, sid)).all();
    expect(runs.some((r) => (r.result as any).trigger === "scheduler" && r.status === "partial" && r.error)).toBe(true);
    const row = db().select().from(schema.savedSearches).where(eq(schema.savedSearches.id, sid)).get()!;
    expect(Date.parse(row.nextRunAt!)).toBeGreaterThan(Date.now());

    const list = await callRoute(savedRoute.GET as any);
    const s = list.data.searches.find((x: any) => x.id === sid);
    expect(s.counts.isNew).toBeGreaterThan(0);
    const newIds = (await callRoute(discoverRoute.GET as any, { url: `/api/discover?savedSearchId=${sid}&onlyNew=1` })).data.jobs.map((j: any) => j.id);
    await callRoute(viewedRoute.POST as any, { body: { ids: newIds } });
    expect((await callRoute(discoverRoute.GET as any, { url: `/api/discover?savedSearchId=${sid}&onlyNew=1` })).data.jobs).toHaveLength(0);

    // Opting out stops scheduled runs again.
    await callRoute(schedulerRoute.PATCH as any, { method: "PATCH", body: { schedulerOptIn: false } });
    const s3 = await runDueWork(new Date(Date.now() + 10 * 86400_000));
    expect(s3.savedSearches.filter((x) => x.searchId === sid)).toHaveLength(0);

    actAs(b.token);
    expect((await callRoute(savedIdRoute.GET as any, { params: { id: sid } })).status).toBe(404);
    expect((await callRoute(runRoute.POST as any, { params: { id: sid } })).status).toBe(404);
    expect((await callRoute(savedIdRoute.DELETE as any, { method: "DELETE", params: { id: sid } })).status).toBe(404);
    actAs(a.token);
    expect((await callRoute(savedIdRoute.DELETE as any, { method: "DELETE", params: { id: sid } })).status).toBe(200);
  });
});
