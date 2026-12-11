import { NextResponse } from "next/server";
import { getSqlite } from "@/lib/db";

/** Unauthenticated liveness check. Returns no personal data. */
export async function GET() {
  try {
    const row = getSqlite().prepare("select count(*) as n from __drizzle_migrations").get() as { n: number };
    return NextResponse.json({ status: "ok", database: "ok", migrationsApplied: row.n, time: new Date().toISOString() });
  } catch (e) {
    return NextResponse.json({ status: "error", database: "error", message: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
