import "server-only";
import { eq, getTableName, is } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import { getDb, schema } from "../../db";
import { deleteAllUserFiles } from "../../files";
import { badRequest } from "../../errors";

const OMIT_COLUMNS = new Set(["passwordHash", "encryptedSecret"]);

function userTables(): { name: string; table: any }[] {
  return (Object.values(schema) as unknown[])
    .filter((t) => is(t as any, SQLiteTable) && "userId" in (t as object))
    .map((t) => ({ name: getTableName(t as any), table: t as any }));
}

/** Full export of everything stored for this user (excluding password hash and provider secrets). */
export function exportAccount(userId: string) {
  const db = getDb();
  const out: Record<string, unknown[]> = {};
  for (const { name, table } of userTables()) {
    const rows = db.select().from(table).where(eq(table.userId, userId)).all() as Record<string, unknown>[];
    out[name] = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !OMIT_COLUMNS.has(k))));
  }
  const u = db.select().from(schema.users).where(eq(schema.users.id, userId)).get();
  return {
    exportedAt: new Date().toISOString(),
    format: "careeros-export@1",
    account: u ? { id: u.id, email: u.email, displayName: u.displayName, createdAt: u.createdAt } : null,
    note: "Uploaded and generated files are not embedded; download them from the document vault and resume library before deleting your account.",
    data: out,
  };
}

/** Counts per table for the deletion impact preview. */
export function accountFootprint(userId: string) {
  const db = getDb();
  const counts: Record<string, number> = {};
  for (const { name, table } of userTables()) {
    const n = db.select().from(table).where(eq(table.userId, userId)).all().length;
    if (n) counts[name] = n;
  }
  return counts;
}

/**
 * Permanently delete the account: all rows cascade from users, and private files are removed.
 * Requires the user's email typed as confirmation. Provider-side retention (AI/search providers) is outside
 * CareerOS's control and is documented in the README.
 */
export function deleteAccount(userId: string, confirmEmail: string) {
  const db = getDb();
  const u = db.select().from(schema.users).where(eq(schema.users.id, userId)).get();
  if (!u) return;
  if (u.email.toLowerCase() !== confirmEmail.trim().toLowerCase()) throw badRequest("Type your account email exactly to confirm deletion");
  db.delete(schema.users).where(eq(schema.users.id, userId)).run();
  deleteAllUserFiles(userId);
}
