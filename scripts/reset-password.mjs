#!/usr/bin/env node
/**
 * Reset the password of a local CareerOS account.
 * Run from the project folder:  npm run reset-password
 * The new password is typed into this terminal (hidden) and stored as a scrypt hash, the same
 * format the app uses. All signed-in sessions for the account are ended. Saved API keys are not
 * affected (they are encrypted with APP_SECRET, not with your password).
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import readline from "node:readline";
import Database from "better-sqlite3";

const root = process.cwd();
const envLocal = path.join(root, ".env.local");
if (fs.existsSync(envLocal)) {
  for (const line of fs.readFileSync(envLocal, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env) && m[2] !== "") process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const dataDir = process.env.CAREEROS_DATA_DIR ? path.resolve(process.env.CAREEROS_DATA_DIR) : path.join(root, "data");
const dbPath = process.env.DATABASE_PATH ? path.resolve(process.env.DATABASE_PATH) : path.join(dataDir, "careeros.db");
if (!fs.existsSync(dbPath)) {
  console.error(`No database found at ${dbPath}. Run this from the CareerOS project folder.`);
  process.exit(1);
}

// One reader for every prompt, so piped or fast-typed input is never lost between questions.
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
let mask = null; // the current hidden prompt, or null when input should echo normally
const write = rl._writeToOutput.bind(rl);
rl._writeToOutput = (s) => {
  if (mask === null || s.startsWith(mask)) return write(mask !== null ? mask : s);
  if (s.includes("\n") || s.includes("\r")) return write("\n");
  write("*".repeat(s.length));
};
const lines = [];
let waiting = null;
rl.on("line", (line) => {
  if (waiting) {
    const resolve = waiting;
    waiting = null;
    resolve(line);
  } else lines.push(line);
});
rl.on("close", () => waiting?.(""));
function ask(question, hidden = false) {
  mask = hidden ? question : null;
  rl.setPrompt(question);
  rl.prompt();
  if (lines.length) return Promise.resolve(lines.shift());
  return new Promise((resolve) => (waiting = resolve));
}
function quit(message, code) {
  rl.close();
  console[code ? "error" : "log"](message);
  process.exit(code);
}

const db = new Database(dbPath);
const users = db.prepare("select id, email from users order by created_at").all();
if (users.length === 0) {
  quit("There are no accounts yet. Open the app to create one.", 1);
}

let user = users[0];
if (users.length > 1) {
  console.log("Accounts:\n" + users.map((u) => `  ${u.email}`).join("\n"));
  const email = (await ask("Email of the account to reset: ")).trim().toLowerCase();
  user = users.find((u) => u.email.toLowerCase() === email);
  if (!user) {
    quit("No account with that email.", 1);
  }
}
console.log(`Resetting the password for: ${user.email}`);

const password = await ask("New password (at least 10 characters): ", true);
if (password.length < 10) {
  quit("Password must be at least 10 characters. Nothing was changed.", 1);
}
const again = await ask("Type it again: ", true);
if (again !== password) {
  quit("The two passwords did not match. Nothing was changed.", 1);
}

const salt = crypto.randomBytes(16);
const hash = `scrypt:${salt.toString("base64")}:${crypto.scryptSync(password, salt, 64).toString("base64")}`;
const now = new Date().toISOString();
db.transaction(() => {
  db.prepare("update users set password_hash = ?, updated_at = ? where id = ?").run(hash, now, user.id);
  db.prepare("delete from sessions where user_id = ?").run(user.id);
})();
db.close();
quit("Password updated. Sign in at http://127.0.0.1:3000 with the new password.", 0);
