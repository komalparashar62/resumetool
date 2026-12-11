import "server-only";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema";
import { dataDir } from "../paths";
import { ensureSystemSeed } from "../seed";

export type DB = BetterSQLite3Database<typeof schema>;

const g = globalThis as unknown as { __careerosDb?: { db: DB; sqlite: Database.Database; path: string } };

export function databasePath(): string {
  if (process.env.DATABASE_PATH) return process.env.DATABASE_PATH;
  return path.join(dataDir(), "careeros.db");
}

/** Returns the singleton Drizzle client. Applies pending migrations and system seeds on first use. */
export function getDb(): DB {
  const p = databasePath();
  if (g.__careerosDb && g.__careerosDb.path === p) return g.__careerosDb.db;
  if (p !== ":memory:") fs.mkdirSync(path.dirname(p), { recursive: true });
  const sqlite = new Database(p);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  g.__careerosDb = { db, sqlite, path: p };
  ensureSystemSeed(db);
  return db;
}

export function getSqlite(): Database.Database {
  getDb();
  return g.__careerosDb!.sqlite;
}

/** Test helper: drop the cached connection so a new DATABASE_PATH takes effect. */
export function resetDbForTests() {
  if (g.__careerosDb) {
    try {
      g.__careerosDb.sqlite.close();
    } catch {}
  }
  g.__careerosDb = undefined;
}

export { schema };
