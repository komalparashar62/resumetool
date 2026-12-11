/**
 * Apply database migrations and system seeds (country locale profiles) outside the web server.
 * Usage: npm run db:migrate   (the app also does this automatically on first start)
 */
import "./load-env";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "../src/lib/db/schema";
import { ensureSystemSeed } from "../src/lib/seed";
import { dataDir } from "../src/lib/paths";

const dbPath = process.env.DATABASE_PATH || path.join(dataDir(), "careeros.db");
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const sqlite = new Database(dbPath);
sqlite.pragma("journal_mode = WAL");
sqlite.pragma("foreign_keys = ON");
const db = drizzle(sqlite, { schema });
migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
ensureSystemSeed(db);
const n = (sqlite.prepare("select count(*) as n from __drizzle_migrations").get() as { n: number }).n;
console.log(`Database ready at ${dbPath} (${n} migration(s) applied, system seeds present).`);
sqlite.close();
