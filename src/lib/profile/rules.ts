import type { ProjectStatus } from "../db/schema";

/** Project lifecycle order. A claim may not assert a stage beyond what approved evidence supports. */
export const STAGE_ORDER: ProjectStatus[] = ["concept", "design", "development", "pilot", "deployed", "measured"];

export function stageIndex(s: ProjectStatus | null | undefined): number {
  return s ? STAGE_ORDER.indexOf(s) : -1;
}

/**
 * Highest stage that may be claimed for a project: its own status, raised only by separate APPROVED
 * evidence whose outcomeStage is higher. A "design" project cannot claim deployed/measured otherwise.
 */
export function maxClaimableStage(projectStatus: ProjectStatus | null | undefined, approvedEvidence: { outcomeStage?: ProjectStatus | null; status?: string }[] = []): ProjectStatus | null {
  let best = stageIndex(projectStatus);
  for (const e of approvedEvidence) {
    if (e.status && e.status !== "approved") continue;
    best = Math.max(best, stageIndex(e.outcomeStage ?? null));
  }
  return best >= 0 ? STAGE_ORDER[best] : null;
}

/** Words that assert a deployed/launched or measured outcome. Used to flag claims beyond the claimable stage. */
export const DEPLOYED_PATTERNS = /\b(deployed|launched|went live|go-live|rolled out|released|shipped|in production|live users|adopted by)\b/i;
export const MEASURED_PATTERNS = /\b(increased|decreased|reduced|improved|grew|saved|boosted|cut)\b[^.]{0,60}\b(\d+(\.\d+)?\s?(%|percent|x|hours|days|users|customers|₹|\$|€|£))/i;

/** Returns the stage a sentence asserts (deployed / measured) or null. */
export function assertedStage(text: string): ProjectStatus | null {
  if (MEASURED_PATTERNS.test(text)) return "measured";
  if (DEPLOYED_PATTERNS.test(text)) return "deployed";
  return null;
}

/** True when `text` claims a stage beyond what is claimable. */
export function exceedsClaimableStage(text: string, claimable: ProjectStatus | null): boolean {
  const asserted = assertedStage(text);
  if (!asserted) return false;
  return stageIndex(asserted) > stageIndex(claimable);
}

/** Parse YYYY, YYYY-MM or YYYY-MM-DD into a Date at the start of that period (UTC). Null if unparseable. */
export function parsePartialDate(s: string | null | undefined): Date | null {
  if (!s) return null;
  const m = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/.exec(s.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = m[2] ? Number(m[2]) - 1 : 0;
  const d = m[3] ? Number(m[3]) : 1;
  if (mo < 0 || mo > 11) return null;
  return new Date(Date.UTC(y, mo, d));
}

export interface Interval {
  startDate: string | null;
  endDate: string | null;
  isCurrent?: boolean;
}

/**
 * Total experience in whole months from date intervals, merging overlaps so concurrent roles are not
 * double-counted. Intervals with an unknown start (or unknown end and not current) are excluded and counted.
 * End dates given as YYYY-MM are treated as inclusive (through the end of that month).
 */
export function experienceMonths(intervals: Interval[], today: Date = new Date()): { months: number; years: number; excluded: number } {
  const ranges: [number, number][] = [];
  let excluded = 0;
  for (const iv of intervals) {
    const start = parsePartialDate(iv.startDate);
    let end: Date | null;
    if (iv.isCurrent) end = today;
    else {
      end = parsePartialDate(iv.endDate);
      if (end && iv.endDate && /^\d{4}-\d{1,2}$/.test(iv.endDate.trim())) end = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 1));
      else if (end && iv.endDate && /^\d{4}$/.test(iv.endDate.trim())) end = new Date(Date.UTC(end.getUTCFullYear() + 1, 0, 1));
    }
    if (!start || !end || end <= start) {
      excluded++;
      continue;
    }
    ranges.push([start.getTime(), end.getTime()]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  const msPerMonth = (365.2425 / 12) * 86400_000;
  const months = Math.floor(merged.reduce((s, [a, b]) => s + (b - a), 0) / msPerMonth + 1e-6);
  return { months, years: Math.round((months / 12) * 10) / 10, excluded };
}
