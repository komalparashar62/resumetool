/** Pure scheduling helpers for saved searches and periodic sync. */

export type Cadence = "manual" | "daily" | "weekly";
export const CADENCE_MS: Record<Exclude<Cadence, "manual">, number> = { daily: 86400_000, weekly: 7 * 86400_000 };
/** Periodic Gmail sync interval once the user has opted in. */
export const EMAIL_SYNC_INTERVAL_MS = 6 * 3600_000;
/** How often the in-process scheduler checks for due work. */
export const SCHEDULER_TICK_MS = 5 * 60_000;

export function computeNextRun(cadence: string, from: Date): string | null {
  if (cadence !== "daily" && cadence !== "weekly") return null;
  return new Date(from.getTime() + CADENCE_MS[cadence]).toISOString();
}

/** The next run when a schedule is (re-)enabled: one cadence after the last run, but never in the past. */
export function initialNextRun(cadence: string, lastRunAt: string | null, now: Date): string | null {
  if (cadence !== "daily" && cadence !== "weekly") return null;
  if (!lastRunAt) return now.toISOString();
  const next = Date.parse(lastRunAt) + CADENCE_MS[cadence];
  return new Date(Math.max(next, now.getTime())).toISOString();
}

export interface SchedulableSearch {
  cadence: string;
  schedulerEnabled: boolean;
  nextRunAt: string | null;
}

/** A saved search is due only with BOTH the per-search toggle and the user's global scheduler opt-in. */
export function isSearchDue(s: SchedulableSearch, userOptedIn: boolean, now: Date): boolean {
  if (!userOptedIn || !s.schedulerEnabled) return false;
  if (s.cadence !== "daily" && s.cadence !== "weekly") return false;
  if (!s.nextRunAt) return true;
  return Date.parse(s.nextRunAt) <= now.getTime();
}

export function isEmailSyncDue(opts: { optedIn: boolean; connected: boolean; nextSyncAt: string | null | undefined }, now: Date): boolean {
  if (!opts.optedIn || !opts.connected) return false;
  if (!opts.nextSyncAt) return true;
  return Date.parse(opts.nextSyncAt) <= now.getTime();
}
