import { describe, it, expect, vi, afterEach } from "vitest";
import { applyFilters, canonicalJobUrl, dedupDecision, dedupeBatch, detectRemoteType, detectSeniority, detectSponsorship, employerTitleLocationKey, isRestrictedHost, matchesQuery, normalizeAdzuna, normalizeAshby, normalizeGreenhouse, normalizeLever, normalizeSearchHits } from "@/lib/discover/normalize";
import { adzunaAdapter, adzunaSearchUrl, boardUrl, fetchBoard } from "@/lib/discover/adapters";
import { classifyPostingStatus } from "@/lib/discover/posting";
import { computeNextRun, initialNextRun, isEmailSyncDue, isSearchDue } from "@/lib/discover/schedule";
import type { NormalizedJob } from "@/lib/discover/types";

const longText = "We are hiring a backend engineer to build payment systems. ".repeat(10);

function job(p: Partial<NormalizedJob>): NormalizedJob {
  return { source: "greenhouse", sourceUrl: "https://boards.greenhouse.io/acme/jobs/1", title: "Backend Engineer", company: "Acme", location: "London, UK", remoteType: "unknown", seniority: null, postedAt: null, salaryMin: null, salaryMax: null, currency: null, sponsorship: "unknown", snippet: null, description: null, postingStatus: "active", ...p };
}

const greenhouseFixture = {
  jobs: [
    { id: 1, title: "Senior Backend Engineer", absolute_url: "https://boards.greenhouse.io/acme/jobs/1?gh_src=abc", updated_at: "2026-11-01T10:00:00-04:00", first_published: "2026-10-20T10:00:00Z", location: { name: "London, United Kingdom (Hybrid)" }, content: "&lt;p&gt;Build APIs. Visa sponsorship is available.&lt;/p&gt;", departments: [{ name: "Engineering" }], company_name: "Acme Ltd" },
  ],
};
const leverFixture = [
  { id: "abc", text: "Product Designer", hostedUrl: "https://jobs.lever.co/beta/abc", createdAt: 1764000000000, categories: { location: "Berlin", team: "Design", commitment: "Full-time" }, workplaceType: "remote", descriptionPlain: "Design things. We are unable to sponsor visas.", lists: [{ text: "Requirements", content: "<li>Figma</li>" }], salaryRange: { min: 60000, max: 80000, currency: "EUR", interval: "per-year-salary" } },
];
const ashbyFixture = {
  jobs: [
    { id: "x1", title: "Data Engineer", location: "Remote - US", isListed: true, isRemote: true, workplaceType: "Remote", descriptionPlain: "Pipelines.", publishedAt: "2026-11-15T00:00:00Z", jobUrl: "https://jobs.ashbyhq.com/gamma/x1", compensation: { summaryComponents: [{ compensationType: "Salary", currencyCode: "USD", minValue: 150000, maxValue: 180000, interval: "1 YEAR" }] } },
    { id: "x2", title: "Hidden role", isListed: false, jobUrl: "https://jobs.ashbyhq.com/gamma/x2" },
  ],
};
const adzunaFixture = {
  results: [
    { id: "1", title: "<strong>Python</strong> Developer", description: "Python role in Manchester.", created: "2026-12-01T00:00:00Z", redirect_url: "https://www.adzuna.co.uk/jobs/land/ad/1?se=x", company: { display_name: "Delta" }, location: { display_name: "Manchester, Greater Manchester" }, salary_min: 50000, salary_max: 60000, salary_is_predicted: "0", category: { label: "IT Jobs" } },
    { id: "2", title: "Data Analyst", description: "Analyst.", created: "2026-12-02T00:00:00Z", redirect_url: "https://www.adzuna.co.uk/jobs/land/ad/2", company: { display_name: "Echo" }, location: { display_name: "Leeds" }, salary_min: 30000, salary_max: 30000, salary_is_predicted: "1" },
  ],
};

describe("adapter normalisation", () => {
  it("normalises Greenhouse (HTML-escaped content, hybrid, sponsorship yes, company name)", () => {
    const [j] = normalizeGreenhouse(greenhouseFixture, "acme");
    expect(j.title).toBe("Senior Backend Engineer");
    expect(j.company).toBe("Acme Ltd");
    expect(j.remoteType).toBe("hybrid");
    expect(j.seniority).toBe("senior");
    expect(j.description).toContain("Build APIs.");
    expect(j.description).not.toContain("<p>");
    expect(j.sponsorship).toBe("yes");
    expect(j.postedAt).toBe("2026-10-20T10:00:00.000Z");
    expect(j.postingStatus).toBe("active");
    expect(j.department).toBe("Engineering");
  });
  it("normalises Lever (workplaceType, salary range, explicit no-sponsorship)", () => {
    const [j] = normalizeLever(leverFixture, "beta");
    expect(j.company).toBe("beta");
    expect(j.remoteType).toBe("remote");
    expect(j.salaryMin).toBe(60000);
    expect(j.currency).toBe("EUR");
    expect(j.sponsorship).toBe("no");
    expect(j.description).toContain("Figma");
    expect(j.postedAt).toBe(new Date(1764000000000).toISOString());
  });
  it("normalises Ashby (unlisted jobs dropped, compensation)", () => {
    const r = normalizeAshby(ashbyFixture, "gamma");
    expect(r).toHaveLength(1);
    expect(r[0].salaryMax).toBe(180000);
    expect(r[0].currency).toBe("USD");
    expect(r[0].remoteType).toBe("remote");
  });
  it("normalises Adzuna and drops predicted salaries (estimates are not stated pay)", () => {
    const r = normalizeAdzuna(adzunaFixture, "gb");
    expect(r[0].title).toBe("Python Developer");
    expect(r[0].currency).toBe("GBP");
    expect(r[0].salaryMin).toBe(50000);
    expect(r[0].postingStatus).toBe("unknown");
    expect(r[1].salaryMin).toBeNull();
    expect(r[1].currency).toBeNull();
  });
  it("web search hits are snippet_unverified with no posting date or company", () => {
    const [h] = normalizeSearchHits([{ url: "https://example.org/jobs/1", title: "Backend Engineer - Acme", snippet: "Apply now", publishedAt: "2026-01-01" }], false);
    expect(h.postingStatus).toBe("snippet_unverified");
    expect(h.postedAt).toBeNull();
    expect(h.company).toBeNull();
  });
});

describe("adapters with stubbed fetch", () => {
  afterEach(() => vi.restoreAllMocks());
  const respond = (data: unknown, status = 200) => vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } }));

  it("Greenhouse/Lever/Ashby hit the documented fixed endpoints", async () => {
    let spy = respond(greenhouseFixture);
    expect((await fetchBoard("greenhouse", "acme"))[0].company).toBe("Acme Ltd");
    expect(String(spy.mock.calls[0][0])).toBe("https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true");
    spy.mockRestore();
    spy = respond(leverFixture);
    expect(await fetchBoard("lever", "beta")).toHaveLength(1);
    expect(String(spy.mock.calls[0][0])).toBe("https://api.lever.co/v0/postings/beta?mode=json");
    spy.mockRestore();
    spy = respond(ashbyFixture);
    expect(await fetchBoard("ashby", "gamma")).toHaveLength(1);
    expect(String(spy.mock.calls[0][0])).toBe("https://api.ashbyhq.com/posting-api/job-board/gamma?includeCompensation=true");
  });
  it("Adzuna builds an authenticated URL and normalises results", async () => {
    const spy = respond(adzunaFixture);
    const r = await adzunaAdapter({ appId: "id1", appKey: "key1" }).search({ query: "python", filters: { country: "gb", city: "Manchester", postedWithinDays: 7 } });
    expect(r).toHaveLength(2);
    const url = new URL(String(spy.mock.calls[0][0]));
    expect(url.host).toBe("api.adzuna.com");
    expect(url.pathname).toBe("/v1/api/jobs/gb/search/1");
    expect(url.searchParams.get("what")).toBe("python");
    expect(url.searchParams.get("where")).toBe("Manchester");
    expect(url.searchParams.get("max_days_old")).toBe("7");
  });
  it("Adzuna requires a supported country; 404 boards raise a clear error; invalid tokens are rejected", async () => {
    await expect(adzunaAdapter({ appId: "a", appKey: "b" }).search({ query: "x", filters: {} })).rejects.toThrow(/country/);
    respond({}, 404);
    await expect(fetchBoard("greenhouse", "missing")).rejects.toThrow(/404/);
    await expect(fetchBoard("lever", "../../etc")).rejects.toThrow(/Invalid/);
    expect(boardUrl("lever", "a b")).toContain("a%20b");
    expect(adzunaSearchUrl({ appId: "a", appKey: "b" }, { query: "q", filters: { country: "us", salaryMin: 100, salaryCurrency: "GBP" } })).not.toContain("salary_min");
  });
});

describe("dedup and canonical rules", () => {
  it("canonical URL strips tracking params, hash, www and trailing slash", () => {
    expect(canonicalJobUrl("https://www.Example.com/jobs/1/?utm_source=x&gh_src=y#apply")).toBe("https://example.com/jobs/1");
    expect(canonicalJobUrl("https://example.com/jobs?id=2&ref=abc")).toBe("https://example.com/jobs?id=2");
    expect(canonicalJobUrl("", "pasted text")).toMatch(/^manual:/);
  });
  it("detects same URL, employer/title/location duplicates and content duplicates", () => {
    const a = job({ description: longText });
    const keys = { canonicalUrls: new Set([canonicalJobUrl(a.sourceUrl)]), etlKeys: new Set([employerTitleLocationKey(a)!]), contentHashes: new Set<string>() };
    expect(dedupDecision(job({ sourceUrl: "https://boards.greenhouse.io/acme/jobs/1?utm_medium=x" }), keys).kind).toBe("same_url");
    expect(dedupDecision(job({ sourceUrl: "https://acme.com/careers/1", company: "ACME Inc.", title: "backend engineer" }), keys)).toEqual({ kind: "duplicate", reason: "employer_title_location" });
    const batch = dedupeBatch([a, job({ sourceUrl: "https://other.example/x", company: "Other", title: "Different", description: longText })]);
    expect(batch).toHaveLength(1);
    expect(employerTitleLocationKey(job({ company: null }))).toBeNull();
  });
});

describe("detection and filters", () => {
  it("sponsorship: unknown is distinct from no", () => {
    expect(detectSponsorship("We cannot sponsor visas")).toBe("no");
    expect(detectSponsorship("Sponsorship is not available for this role")).toBe("no");
    expect(detectSponsorship("Visa sponsorship is available")).toBe("yes");
    expect(detectSponsorship("Great team and benefits")).toBe("unknown");
  });
  it("remote/seniority detection never assumes onsite", () => {
    expect(detectRemoteType("London")).toBe("unknown");
    expect(detectRemoteType("Remote (EU)")).toBe("remote");
    expect(detectSeniority("Staff Engineer")).toBe("lead");
    expect(detectSeniority("Software Engineer")).toBeNull();
  });
  it("filters exclude only known conflicts; sponsorship filter keeps unknown separate", () => {
    const jobs = [
      job({ title: "Backend Engineer", sponsorship: "yes", location: "London, UK", remoteType: "hybrid", postedAt: "2026-12-01T00:00:00Z", salaryMax: 90000, currency: "GBP" }),
      job({ sourceUrl: "https://x/2", title: "Backend Engineer", sponsorship: "no", location: "Berlin, Germany" }),
      job({ sourceUrl: "https://x/3", title: "Backend Engineer", sponsorship: "unknown", location: null, postedAt: "2026-01-01T00:00:00Z" }),
    ];
    const now = new Date("2026-12-08T00:00:00Z");
    expect(applyFilters(jobs, { sponsorship: "unknown" }, now)).toHaveLength(1);
    expect(applyFilters(jobs, { sponsorship: "yes_or_unknown" }, now)).toHaveLength(2);
    expect(applyFilters(jobs, { sponsorship: "no" }, now)).toHaveLength(1);
    expect(applyFilters(jobs, { country: "gb" }, now).map((j) => j.sourceUrl)).toEqual([jobs[0].sourceUrl, "https://x/3"]);
    expect(applyFilters(jobs, { postedWithinDays: 30 }, now)).toHaveLength(2);
    expect(applyFilters(jobs, { salaryMin: 100000, salaryCurrency: "GBP" }, now)).toHaveLength(2);
    expect(applyFilters(jobs, { workModels: ["remote"] }, now)).toHaveLength(2);
    expect(matchesQuery(jobs[0], "backend")).toBe(true);
    expect(matchesQuery(jobs[0], "designer")).toBe(false);
  });
  it("query matching needs every key word, ignores seniority words and accepts alternatives", () => {
    const pm = { title: "Product Manager, Payments", department: "Product" } as Parameters<typeof matchesQuery>[0];
    const em = { title: "Engineering Manager", department: "Engineering" } as Parameters<typeof matchesQuery>[0];
    expect(matchesQuery(pm, "product manager")).toBe(true);
    expect(matchesQuery(em, "product manager")).toBe(false);
    expect(matchesQuery(pm, "senior product manager")).toBe(true);
    expect(matchesQuery(pm, "PM")).toBe(true);
    expect(matchesQuery(em, "designer, engineering manager")).toBe(true);
    expect(matchesQuery(em, "designer or analyst")).toBe(false);
    expect(matchesQuery(em, "")).toBe(true);
  });
  it("restricted platforms are recognised (never fetched)", () => {
    expect(isRestrictedHost("https://www.linkedin.com/jobs/view/1")).toBe(true);
    expect(isRestrictedHost("https://uk.indeed.com/viewjob?jk=1")).toBe(true);
    expect(isRestrictedHost("https://www.glassdoor.co.uk/job")).toBe(true);
    expect(isRestrictedHost("https://boards.greenhouse.io/acme")).toBe(false);
  });
});

describe("posting status classification", () => {
  it("maps HTTP results to active / expired / inaccessible / unknown", () => {
    expect(classifyPostingStatus({ httpStatus: 200, text: "Apply now for this role" }).status).toBe("active");
    expect(classifyPostingStatus({ httpStatus: 404 }).status).toBe("expired");
    expect(classifyPostingStatus({ httpStatus: 410 }).status).toBe("expired");
    expect(classifyPostingStatus({ httpStatus: 200, text: "This job is no longer available." }).status).toBe("expired");
    expect(classifyPostingStatus({ httpStatus: 200, text: "x", finalUrl: "https://boards.greenhouse.io/acme?error=true" }).status).toBe("expired");
    expect(classifyPostingStatus({ httpStatus: 200, text: "x", validThrough: "2026-01-01", now: new Date("2026-12-01") }).status).toBe("expired");
    expect(classifyPostingStatus({ httpStatus: 401 }).status).toBe("inaccessible");
    expect(classifyPostingStatus({ httpStatus: 403 }).status).toBe("inaccessible");
    expect(classifyPostingStatus({ httpStatus: 200, loginWall: true }).status).toBe("inaccessible");
    expect(classifyPostingStatus({ error: "timed out" }).status).toBe("unknown");
    expect(classifyPostingStatus({ httpStatus: 503 }).status).toBe("unknown");
    expect(classifyPostingStatus({ httpStatus: 200, text: "blog post", fromSearchSnippet: true, hasJobPosting: false }).status).toBe("unknown");
    expect(classifyPostingStatus({ httpStatus: 200, text: "posting", fromSearchSnippet: true, hasJobPosting: true }).status).toBe("active");
  });
});

describe("scheduler due calculation", () => {
  const now = new Date("2026-12-08T12:00:00Z");
  it("requires both the per-search toggle and the global opt-in", () => {
    const s = { cadence: "daily", schedulerEnabled: true, nextRunAt: "2026-12-08T11:00:00Z" };
    expect(isSearchDue(s, false, now)).toBe(false);
    expect(isSearchDue({ ...s, schedulerEnabled: false }, true, now)).toBe(false);
    expect(isSearchDue({ ...s, cadence: "manual" }, true, now)).toBe(false);
    expect(isSearchDue(s, true, now)).toBe(true);
    expect(isSearchDue({ ...s, nextRunAt: "2026-12-08T13:00:00Z" }, true, now)).toBe(false);
    expect(isSearchDue({ ...s, nextRunAt: null }, true, now)).toBe(true);
  });
  it("computes next runs by cadence and never schedules in the past", () => {
    expect(computeNextRun("daily", now)).toBe("2026-12-09T12:00:00.000Z");
    expect(computeNextRun("weekly", now)).toBe("2026-12-15T12:00:00.000Z");
    expect(computeNextRun("manual", now)).toBeNull();
    expect(initialNextRun("daily", "2026-12-01T00:00:00Z", now)).toBe(now.toISOString());
    expect(initialNextRun("weekly", "2026-12-07T12:00:00Z", now)).toBe("2026-12-14T12:00:00.000Z");
  });
  it("email sync is due only when opted in and connected", () => {
    expect(isEmailSyncDue({ optedIn: false, connected: true, nextSyncAt: null }, now)).toBe(false);
    expect(isEmailSyncDue({ optedIn: true, connected: false, nextSyncAt: null }, now)).toBe(false);
    expect(isEmailSyncDue({ optedIn: true, connected: true, nextSyncAt: null }, now)).toBe(true);
  });
});
