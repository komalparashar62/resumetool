/**
 * Pure time-zone helpers (no DB, client-safe). Date/times are stored as UTC ISO strings plus the
 * original IANA time zone; these helpers convert between a wall-clock time in a zone and UTC.
 */

/** True if `tz` is a valid IANA time zone name accepted by Intl. */
export function isValidTimeZone(tz: string | null | undefined): tz is string {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function partsInZone(utcMs: number, tz: string) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const p: Record<string, number> = {};
  for (const part of fmt.formatToParts(new Date(utcMs))) if (part.type !== "literal") p[part.type] = Number(part.value);
  return { year: p.year, month: p.month, day: p.day, hour: p.hour === 24 ? 0 : p.hour, minute: p.minute, second: p.second };
}

/** Offset (ms) of `tz` from UTC at the instant `utcMs` (positive east of Greenwich). */
export function zoneOffsetMs(utcMs: number, tz: string): number {
  const p = partsInZone(utcMs, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/;

/**
 * Convert a wall-clock local date/time ("YYYY-MM-DDTHH:mm[:ss]" or "YYYY-MM-DD") in IANA zone `tz`
 * to a UTC ISO string. Returns null for malformed input or an unknown zone.
 * Non-existent local times (inside a DST gap) resolve to an adjacent valid instant.
 */
export function zonedLocalToUtc(local: string, tz: string): string | null {
  const m = LOCAL_RE.exec(local.trim());
  if (!m || !isValidTimeZone(tz)) return null;
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4] ?? "0", m[5] ?? "0", m[6] ?? "0"].map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  let utc = guess - zoneOffsetMs(guess, tz);
  const second = guess - zoneOffsetMs(utc, tz);
  if (second !== utc) utc = second;
  const check = new Date(utc);
  if (isNaN(check.getTime())) return null;
  return check.toISOString();
}

/** Format a UTC ISO instant as a wall-clock "YYYY-MM-DDTHH:mm" string in `tz` (for datetime-local inputs). */
export function utcToZonedLocal(utcIso: string | null | undefined, tz: string | null | undefined): string {
  if (!utcIso) return "";
  const ms = Date.parse(utcIso);
  if (isNaN(ms)) return "";
  const zone = isValidTimeZone(tz) ? tz : "UTC";
  const p = partsInZone(ms, zone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Calendar date "YYYY-MM-DD" of an instant in `tz` (UTC when the zone is unknown). */
export function dateInZone(instant: Date, tz: string | null | undefined): string {
  const zone = isValidTimeZone(tz) ? tz : "UTC";
  return utcToZonedLocal(instant.toISOString(), zone).slice(0, 10);
}

/** Human label for an instant in its original zone, e.g. "2026-03-02 14:30 (Europe/Berlin)". */
export function formatInZone(utcIso: string | null | undefined, tz: string | null | undefined): string {
  if (!utcIso) return "Not scheduled";
  const zone = isValidTimeZone(tz) ? tz : "UTC";
  return `${utcToZonedLocal(utcIso, zone).replace("T", " ")} (${zone})`;
}

/** Add `days` to a "YYYY-MM-DD" date string. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
