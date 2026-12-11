#!/usr/bin/env node
/**
 * Start a production build of CareerOS for Playwright with deterministic TEST fixtures and a throwaway data folder.
 * The app shows a red TEST MODE banner; fixture output is never presented as real data.
 * Usage: node scripts/e2e-server.mjs [port]
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

const port = process.argv[2] || "3100";
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "careeros-e2e-"));
const env = {
  ...process.env,
  CAREEROS_E2E: "1",
  CAREEROS_FIXTURE_AI: "1",
  CAREEROS_DATA_DIR: dataDir,
  APP_SECRET: "e2e-only-secret-not-for-real-use-000000",
  NEXT_TELEMETRY_DISABLED: "1",
};
// Never use real provider keys during e2e.
for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_USE_DEFAULT_CREDENTIALS", "OPENAI_API_KEY", "TAVILY_API_KEY", "BRAVE_SEARCH_API_KEY", "SEARCH_PROVIDER", "ADZUNA_APP_ID", "ADZUNA_APP_KEY", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "SMTP_HOST"]) delete env[k];

const nextBin = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
if (!process.env.E2E_SKIP_BUILD) {
  const b = spawnSync(process.execPath, [nextBin, "build"], { stdio: "inherit", env });
  if (b.status !== 0) process.exit(b.status ?? 1);
}
console.log(`[e2e] data folder ${dataDir}`);
const child = spawn(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", port], { stdio: "inherit", env });
const stop = () => {
  child.kill("SIGTERM");
  fs.rmSync(dataDir, { recursive: true, force: true });
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
child.on("exit", (code) => {
  fs.rmSync(dataDir, { recursive: true, force: true });
  process.exit(code ?? 0);
});
