import { test, expect, type Page, type APIRequestContext } from "@playwright/test";

/**
 * End-to-end flow in TEST MODE (deterministic fixtures, throwaway data folder):
 * setup → profile facts approved → add JD → one-click Prepare application → resume locales →
 * tracker (mark applied) → interview (+ .ics) → offer → every main screen renders.
 */

const EMAIL = "e2e@example.test";
const PASSWORD = "e2e-password-123";

const JD = `Senior Product Manager — Acme Analytics (London, UK, hybrid)
We are looking for a Senior Product Manager to own our analytics platform roadmap.
Requirements:
- 5+ years of product management experience (required)
- Experience with B2B SaaS analytics products (required)
- SQL and data analysis skills (required)
- Experience running A/B experiments (preferred)
- Stakeholder management across engineering and design
Benefits: hybrid working, pension.`;

async function ok(res: Awaited<ReturnType<APIRequestContext["post"]>>): Promise<any> {
  if (!res.ok()) throw new Error(`${res.url()} → ${res.status()}: ${await res.text()}`);
  return res.json();
}

async function seedApprovedProfile(request: APIRequestContext) {
  const exp = await ok(await request.post("/api/profile/experiences", { data: { employer: "Example Corp", title: "Product Manager", startDate: "2018-01", isCurrent: true } }));
  const items: { type: string; id: string }[] = [{ type: "experiences", id: exp.item.id }];
  for (const claim of [
    "Led the roadmap for a B2B SaaS analytics dashboard used by enterprise customers.",
    "Wrote SQL queries to analyse product usage and prioritise features.",
    "Ran A/B experiments on onboarding flows with engineering and design.",
  ]) {
    const ev = await ok(await request.post("/api/evidence", { data: { parentType: "experience", parentId: exp.item.id, kind: "achievement", claim, contribution: "individual" } }));
    items.push({ type: "evidence", id: ev.item.id });
  }
  const sk = await ok(await request.post("/api/profile/skills", { data: { name: "SQL" } }));
  items.push({ type: "skills", id: sk.item.id });
  await ok(await request.post("/api/profile/review", { data: { action: "approve", items } }));
}

async function expectNoCrash(page: Page) {
  await expect(page.getByText("Something went wrong", { exact: false })).toHaveCount(0);
  await expect(page.getByText("Application error", { exact: false })).toHaveCount(0);
}

test.describe.configure({ mode: "serial" });

test("first-run setup, full application flow and every main screen", async ({ page }) => {
  // --- Setup (first account) ---
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup/);
  await page.getByLabel("Your name").fill("E2E Tester");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: /create|set up|start/i }).click();
  await page.waitForURL(/\/onboarding/);
  await expect(page.getByText(/test mode/i).first()).toBeVisible();

  // --- Career facts (created as drafts, then explicitly approved) ---
  await seedApprovedProfile(page.request);
  await page.goto("/profile?tab=evidence");
  await expect(page.getByText("Wrote SQL queries to analyse product usage", { exact: false }).first()).toBeVisible();
  await expectNoCrash(page);

  // --- Add JD and run the one-click package ---
  await page.goto("/jobs/new");
  await page.getByLabel("Job description text").fill(JD);
  await page.getByLabel("Job title").fill("Senior Product Manager");
  await page.getByLabel("Company").fill("Acme Analytics");
  await page.getByLabel("Location", { exact: false }).first().fill("London, UK");
  await page.getByRole("button", { name: "Prepare application" }).click();
  await page.waitForURL(/\/jobs\/[0-9a-f-]{36}$/);
  const jobId = page.url().split("/").pop()!;

  const panel = page.locator("section", { has: page.getByRole("heading", { name: "Application package" }) });
  await expect(panel).toBeVisible({ timeout: 30_000 });
  await expect(panel.getByText("Next step")).toBeVisible({ timeout: 90_000 });
  const run = await ok(await page.request.get(`/api/jobs/${jobId}/runs`));
  for (const s of run.run.steps) expect(s.status, `${s.key}: ${s.error ?? ""}`).toBe("succeeded");

  // Results are reachable from the workspace tabs
  for (const tab of ["analysis", "resume", "company", "interview", "application", "outreach"]) {
    await page.goto(`/jobs/${jobId}/${tab}`);
    await expect(page.locator("h1")).toBeVisible();
    await expectNoCrash(page);
  }

  // --- Locale handling: IN / US / UK / other country → generic fallback ---
  for (const code of ["IN", "US", "UK", "FR"]) {
    const r = await ok(await page.request.post(`/api/jobs/${jobId}/resumes`, { data: { mode: "assemble", localeCode: code } }));
    expect(r.version.localeCode).toBe(code === "FR" ? "GENERIC" : code);
  }

  // --- Tracker: explicit "mark applied" (CareerOS never submits) ---
  const ws = await ok(await page.request.get(`/api/jobs/${jobId}/application`));
  const applicationId = (ws.applications ?? ws.attempts ?? [ws.application]).filter(Boolean)[0].id;
  await ok(await page.request.post(`/api/applications/${applicationId}/applied`, { data: { channel: "company_site", appliedAtLocal: "2026-12-01T10:00", timezone: "Europe/London" } }));
  await page.goto("/tracker");
  await expect(page.getByText("Senior Product Manager").first()).toBeVisible();
  await expectNoCrash(page);

  // --- Interview with calendar file (5 days ahead, so Home lists it as upcoming) ---
  const d = new Date(Date.now() + 5 * 86400_000);
  const ymd = d.toISOString().slice(0, 10);
  const iv = await ok(
    await page.request.post("/api/interviews", {
      data: { jobId, applicationId, roundName: "Hiring manager", roundType: "hiring_manager", scheduledLocal: `${ymd}T14:30`, timezone: "UTC", durationMinutes: 45, setStatusInterviewing: true },
    }),
  );
  const ics = await page.request.get(`/api/interviews/${iv.interview.id}/ics`);
  expect(ics.ok()).toBeTruthy();
  const icsText = await ics.text();
  expect(icsText).toContain("BEGIN:VCALENDAR");
  expect(icsText).toContain(`DTSTART:${ymd.replaceAll("-", "")}T143000Z`);

  // --- Offer ---
  await ok(await page.request.post("/api/offers", { data: { jobId, applicationId, label: "Acme offer", baseSalary: 95000, currency: "GBP", frequency: "annual", setStatusOffer: true } }));
  await page.goto("/tracker/offers");
  await expect(page.getByText("Acme offer").first()).toBeVisible();
  const job = await ok(await page.request.get(`/api/jobs/${jobId}`));
  expect((job.job ?? job).status).toBe("offer");

  // --- Home shows the work ---
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening), E2E/ })).toBeVisible();
  await expect(page.getByText("Hiring manager", { exact: false }).first()).toBeVisible();

  // --- Every main screen renders without errors ---
  for (const path of [
    "/profile",
    "/profile?tab=stories",
    "/profile/mining",
    "/discover",
    "/jobs",
    "/studio",
    "/studio/resumes",
    "/studio/templates",
    "/studio/outreach",
    "/studio/portfolio",
    "/studio/linkedin",
    "/studio/screening",
    "/companies",
    "/companies/countries",
    "/companies/teardowns",
    "/interviews",
    "/interviews/plans",
    "/interviews/practice",
    "/interviews/feedback",
    "/growth",
    "/tracker/analytics",
    "/settings?tab=providers",
    "/settings?tab=preferences",
    "/settings?tab=usage",
    "/settings?tab=locales",
    "/settings?tab=documents",
    "/settings?tab=integrations",
    "/settings?tab=privacy",
    "/settings?tab=health",
  ]) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBeLessThan(400);
    await expect(page.locator("h1").first(), path).toBeVisible();
    await expectNoCrash(page);
  }
});

test("signed-out users are sent to login and APIs refuse access", async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto("/jobs");
  await expect(page).toHaveURL(/\/login/);
  const r = await page.request.get("/api/jobs");
  expect(r.status()).toBe(401);
  // Second account creation is disabled
  const s = await page.request.post("/api/auth/setup", { data: { email: "other@example.test", displayName: "Other", password: "another-password-1" } });
  expect(s.status()).toBeGreaterThanOrEqual(400);
  // Login works
  await page.goto("/login");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: /sign in|log in/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await ctx.close();
});
