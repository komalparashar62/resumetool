#!/usr/bin/env node
/**
 * First-time local setup:
 *  1. checks the Node.js version
 *  2. creates .env.local from .env.example with a freshly generated APP_SECRET (never overwrites an existing file)
 *  3. creates the private data folder
 *  4. applies database migrations and system seeds
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 20 || (major === 20 && minor < 9)) {
  console.error(`CareerOS needs Node.js 20.9 or newer (you have ${process.versions.node}).`);
  process.exit(1);
}

const envLocal = path.join(root, ".env.local");
const envExample = path.join(root, ".env.example");
if (!fs.existsSync(envLocal)) {
  let text = fs.existsSync(envExample) ? fs.readFileSync(envExample, "utf8") : "APP_SECRET=\n";
  const secret = crypto.randomBytes(32).toString("base64url");
  text = /^APP_SECRET=.*$/m.test(text) ? text.replace(/^APP_SECRET=.*$/m, `APP_SECRET=${secret}`) : `APP_SECRET=${secret}\n${text}`;
  fs.writeFileSync(envLocal, text, { mode: 0o600 });
  console.log("Created .env.local with a new APP_SECRET (keep this file private; it encrypts stored API keys).");
} else {
  console.log(".env.local already exists — left unchanged.");
}

// Load .env.local for the migration step (simple KEY=VALUE parser).
for (const line of fs.readFileSync(envLocal, "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !(m[1] in process.env) && m[2] !== "") process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const dataDir = process.env.CAREEROS_DATA_DIR ? path.resolve(process.env.CAREEROS_DATA_DIR) : path.join(root, "data");
fs.mkdirSync(path.join(dataDir, "files"), { recursive: true });
console.log(`Data folder: ${dataDir}`);

const r = spawnSync(process.execPath, [path.join(root, "node_modules", "tsx", "dist", "cli.mjs"), "scripts/migrate.ts"], { stdio: "inherit", env: process.env });
if (r.status !== 0) {
  console.error("Database migration failed. See the error above.");
  process.exit(r.status ?? 1);
}
console.log("\nSetup complete. Start CareerOS with:  npm run dev   then open http://127.0.0.1:3000");
