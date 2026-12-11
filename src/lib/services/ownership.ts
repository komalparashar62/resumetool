import "server-only";
import { and, eq } from "drizzle-orm";
import type { SQLiteTableWithColumns } from "drizzle-orm/sqlite-core";
import { getDb } from "../db";
import { notFound } from "../errors";

/**
 * Load a row by id that belongs to the user, or throw 404 (never reveals other users' records).
 * Usage: const job = getOwned(schema.jobs, id, user.id, "Job");
 */
export function getOwned<T extends SQLiteTableWithColumns<any>>(table: T, id: string, userId: string, label = "Resource"): T["$inferSelect"] {
  const row = getDb()
    .select()
    .from(table as any)
    .where(and(eq((table as any).id, id), eq((table as any).userId, userId)))
    .get();
  if (!row) throw notFound(label);
  return row as T["$inferSelect"];
}

export function findOwned<T extends SQLiteTableWithColumns<any>>(table: T, id: string | null | undefined, userId: string): T["$inferSelect"] | null {
  if (!id) return null;
  const row = getDb()
    .select()
    .from(table as any)
    .where(and(eq((table as any).id, id), eq((table as any).userId, userId)))
    .get();
  return (row as T["$inferSelect"]) ?? null;
}
