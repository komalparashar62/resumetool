import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "../db";
import { nowIso } from "../util";
import { getUserSettings } from "./settings";
import { isEmailSyncDue, isSearchDue, SCHEDULER_TICK_MS, EMAIL_SYNC_INTERVAL_MS } from "../discover/schedule";

/**
 * In-process scheduler for opted-in saved searches and opted-in periodic Gmail sync.
 * Runs only while CareerOS is running; it never claims background monitoring when stopped.
 * Nothing runs unless the user explicitly opted in (global setting AND per-search toggle for searches).
 */

const g = globalThis as unknown as {
  __careerosScheduler?: { timer: NodeJS.Timeout | null; running: boolean; startedAt: string | null; lastTickAt: string | null; lastTickError: string | null };
};
function state() {
  return (g.__careerosScheduler ??= { timer: null, running: false, startedAt: null, lastTickAt: null, lastTickError: null });
}

export interface DueWorkSummary {
  skipped?: "already_running";
  savedSearches: { userId: string; searchId: string; status: string; error: string | null }[];
  emailSyncs: { userId: string; status: string; error: string | null }[];
}

/** Run everything that is due now. Guards against overlapping runs. Exported for tests and manual invocation. */
export async function runDueWork(now: Date = new Date()): Promise<DueWorkSummary> {
  const st = state();
  const summary: DueWorkSummary = { savedSearches: [], emailSyncs: [] };
  if (st.running) return { ...summary, skipped: "already_running" };
  st.running = true;
  try {
    const { scheduledSearches, runSavedSearch } = await import("./discover");
    const optIn = new Map<string, boolean>();
    const opted = (userId: string) => {
      if (!optIn.has(userId)) optIn.set(userId, getUserSettings(userId).schedulerOptIn === true);
      return optIn.get(userId)!;
    };
    for (const s of scheduledSearches()) {
      if (!isSearchDue(s, opted(s.userId), now)) continue;
      try {
        const r = await runSavedSearch(s.userId, s.id, { trigger: "scheduler", now });
        summary.savedSearches.push({ userId: s.userId, searchId: s.id, status: r.status, error: r.error });
      } catch (e) {
        summary.savedSearches.push({ userId: s.userId, searchId: s.id, status: "failed", error: (e as Error).message });
      }
    }
    const { periodicSyncUsers, googleNextSyncAt, syncGmail } = await import("./integrations/google");
    for (const userId of periodicSyncUsers()) {
      const optedIn = getUserSettings(userId).periodicEmailSyncOptIn === true;
      if (!isEmailSyncDue({ optedIn, connected: true, nextSyncAt: googleNextSyncAt(userId) }, now)) continue;
      try {
        await syncGmail(userId, { trigger: "scheduler" });
        summary.emailSyncs.push({ userId, status: "succeeded", error: null });
      } catch (e) {
        summary.emailSyncs.push({ userId, status: "failed", error: (e as Error).message });
      }
    }
    st.lastTickError = null;
  } catch (e) {
    st.lastTickError = (e as Error).message;
    throw e;
  } finally {
    st.lastTickAt = nowIso();
    st.running = false;
  }
  return summary;
}

/** Start the single in-process interval (idempotent). Skipped in tests and during `next build`. */
export function startScheduler(): void {
  if (process.env.NODE_ENV === "test" || process.env.NEXT_PHASE === "phase-production-build" || process.env.CAREEROS_DISABLE_SCHEDULER === "1") return;
  const st = state();
  if (st.timer) return;
  const tick = () => {
    runDueWork().catch((e) => console.error("[careeros] scheduler tick failed:", (e as Error).message));
  };
  st.timer = setInterval(tick, SCHEDULER_TICK_MS);
  st.timer.unref?.();
  st.startedAt = nowIso();
  const first = setTimeout(tick, 30_000);
  first.unref?.();
}

export function stopSchedulerForTests() {
  const st = state();
  if (st.timer) clearInterval(st.timer);
  st.timer = null;
}

/** Status for GET /api/scheduler (per user). */
export function schedulerStatus(userId: string) {
  const st = state();
  const db = getDb();
  const settings = getUserSettings(userId);
  const searches = db.select().from(schema.savedSearches).where(eq(schema.savedSearches.userId, userId)).all();
  const runs = db
    .select()
    .from(schema.scheduledRuns)
    .where(and(eq(schema.scheduledRuns.userId, userId), inArray(schema.scheduledRuns.kind, ["saved_search", "email_sync"])))
    .orderBy(desc(schema.scheduledRuns.startedAt))
    .limit(30)
    .all();
  const names = new Map(searches.map((s) => [s.id, s.name]));
  const scheduled = searches.filter((s) => s.schedulerEnabled && s.cadence !== "manual");
  return {
    note: "Scheduled work only runs while CareerOS is running on this computer/server. When CareerOS is stopped, nothing is checked and no alerts are sent.",
    running: !!st.timer,
    processStartedAt: st.startedAt,
    lastTickAt: st.lastTickAt,
    lastTickError: st.lastTickError,
    tickIntervalMinutes: SCHEDULER_TICK_MS / 60_000,
    emailSyncIntervalHours: EMAIL_SYNC_INTERVAL_MS / 3600_000,
    optIns: { schedulerOptIn: settings.schedulerOptIn === true, emailAlertsOptIn: settings.emailAlertsOptIn === true, periodicEmailSyncOptIn: settings.periodicEmailSyncOptIn === true },
    searches: scheduled.map((s) => ({ id: s.id, name: s.name, cadence: s.cadence, lastRunAt: s.lastRunAt, nextRunAt: settings.schedulerOptIn ? s.nextRunAt : null, lastError: s.lastError, activeNow: settings.schedulerOptIn === true })),
    recentRuns: runs.map((r) => ({ id: r.id, kind: r.kind, refId: r.refId, name: r.refId ? (names.get(r.refId) ?? null) : r.kind === "email_sync" ? "Gmail sync" : null, status: r.status, startedAt: r.startedAt, finishedAt: r.finishedAt, error: r.error, trigger: (r.result as { trigger?: string })?.trigger ?? null })),
    recentErrors: runs.filter((r) => r.error).slice(0, 10).map((r) => ({ id: r.id, kind: r.kind, name: r.refId ? (names.get(r.refId) ?? null) : "Gmail sync", startedAt: r.startedAt, error: r.error })),
  };
}
