#!/usr/bin/env node
/**
 * Design preview: a second CareerOS instance in TEST MODE with sample data, for reviewing and restyling screens
 * without touching your real data. Runs beside the normal app (separate port, data folder and build folder).
 *
 *   node scripts/design-preview.mjs [port]      (default port 3100)
 *
 * Data lives in .design-preview/data (git-ignored). Delete that folder to start over with fresh sample data.
 * AI and web search use deterministic test fixtures (red TEST MODE banner); no real provider is ever called.
 * Sign in with the test account below. It exists only in this throwaway data folder.
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export const TEST_ACCOUNT = { email: "design@example.test", password: "design-preview-only-123", displayName: "Alex Rivera" };

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = process.argv[2] || "3100";
const base = `http://127.0.0.1:${port}`;
const dataDir = path.join(root, ".design-preview", "data");
fs.mkdirSync(dataDir, { recursive: true });

const env = {
  ...process.env,
  CAREEROS_E2E: "1",
  CAREEROS_FIXTURE_AI: "1",
  CAREEROS_DATA_DIR: dataDir,
  APP_SECRET: "design-preview-only-secret-not-for-real-use",
  NEXT_DIST_DIR: path.join(".design-preview", "next"),
  NEXT_TELEMETRY_DISABLED: "1",
};
delete env.DATABASE_PATH;
// Never call real providers from the preview.
for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_USE_DEFAULT_CREDENTIALS", "OPENAI_API_KEY", "GROQ_API_KEY", "TAVILY_API_KEY", "BRAVE_SEARCH_API_KEY", "SEARCH_PROVIDER", "ADZUNA_APP_ID", "ADZUNA_APP_KEY", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "SMTP_HOST"]) delete env[k];

const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
const child = spawn(process.execPath, [nextBin, "dev", "-H", "127.0.0.1", "-p", port], { cwd: root, stdio: "inherit", env });
const stop = () => child.kill("SIGTERM");
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
child.on("exit", (code) => process.exit(code ?? 0));

// ── Sample data (only when the preview database has no account yet) ─────────────────────────
let cookie = "";
async function api(method, url, body) {
  const res = await fetch(base + url, { method, headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
  return data;
}

async function waitForServer() {
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`${base}/api/health`);
      if (r.status < 500) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error("preview server did not start");
}

const JOBS = [
  {
    title: "Senior Product Manager",
    company: "Acme Analytics",
    location: "London, UK",
    text: `Senior Product Manager — Acme Analytics (London, UK, hybrid)
We are looking for a Senior Product Manager to own our analytics platform roadmap.
Requirements:
- 5+ years of product management experience (required)
- Experience with B2B SaaS analytics products (required)
- SQL and data analysis skills (required)
- Experience running A/B experiments (preferred)
- Stakeholder management across engineering and design
Benefits: hybrid working, pension.`,
  },
  {
    title: "Product Manager, Payments",
    company: "Northwind Bank",
    location: "Bengaluru, India",
    text: `Product Manager, Payments — Northwind Bank (Bengaluru, India)
Own the roadmap for merchant payments and settlement.
Requirements:
- 3+ years of product management in fintech or banking (required)
- Experience with payment integrations and APIs (required)
- Working with compliance and risk teams (preferred)
- Data-driven decision making, comfortable with SQL (preferred)`,
  },
];

async function seed() {
  await waitForServer();
  try {
    await api("POST", "/api/auth/setup", TEST_ACCOUNT);
  } catch (e) {
    if (String(e).includes("403")) return console.log(`[design-preview] sample data already present. Sign in at ${base} as ${TEST_ACCOUNT.email}`);
    throw e;
  }
  const items = [];
  const roles = [
    { employer: "Example Corp", title: "Senior Product Manager", startDate: "2021-04", isCurrent: true, claims: ["Led the roadmap for a B2B SaaS analytics dashboard used by 300+ enterprise customers.", "Wrote SQL queries to analyse product usage and prioritise features.", "Ran A/B experiments on onboarding flows with engineering and design."] },
    { employer: "Brightside Logistics", title: "Product Manager", startDate: "2018-01", endDate: "2021-03", claims: ["Launched a delivery-tracking integration with three courier partners.", "Cut manual order reconciliation by building an exceptions dashboard."] },
  ];
  for (const r of roles) {
    const { claims, ...role } = r;
    const exp = await api("POST", "/api/profile/experiences", role);
    items.push({ type: "experiences", id: exp.item.id });
    for (const claim of claims) {
      const ev = await api("POST", "/api/evidence", { parentType: "experience", parentId: exp.item.id, kind: "achievement", claim, contribution: "individual" });
      items.push({ type: "evidence", id: ev.item.id });
    }
  }
  for (const name of ["SQL", "Roadmapping", "A/B testing", "Stakeholder management", "APIs"]) {
    const sk = await api("POST", "/api/profile/skills", { name });
    items.push({ type: "skills", id: sk.item.id });
  }
  await api("POST", "/api/profile/review", { action: "approve", items });
  for (const j of JOBS) {
    const created = await api("POST", "/api/jobs", j);
    const id = created.job?.id ?? created.id;
    if (id) await api("POST", `/api/jobs/${id}/prepare`, {}).catch((e) => console.log("[design-preview] prepare:", String(e).slice(0, 160)));
  }
  console.log(`[design-preview] sample data ready. Sign in at ${base} as ${TEST_ACCOUNT.email}`);
}
seed().catch((e) => console.error("[design-preview] seeding failed:", e.message));
