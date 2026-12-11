/** Deterministic resume date formatting per locale rule `dateFormat` (e.g. "MMM YYYY", "MM/YYYY"). */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatResumeDate(value: string | null | undefined, dateFormat = "MMM YYYY"): string {
  if (!value) return "";
  const m = /^(\d{4})(?:-(\d{1,2}))?/.exec(value.trim());
  if (!m) return value.trim();
  const year = m[1];
  if (!m[2]) return year;
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return year;
  const mm = String(mo).padStart(2, "0");
  return dateFormat
    .replace("YYYY", year)
    .replace("MMM", MONTHS[mo - 1])
    .replace("MM", mm);
}

export function formatDateRange(start: string | null | undefined, end: string | null | undefined, isCurrent: boolean, dateFormat = "MMM YYYY"): string | null {
  const s = formatResumeDate(start, dateFormat);
  const e = isCurrent ? "Present" : formatResumeDate(end, dateFormat);
  if (!s && !e) return null;
  if (!s) return e;
  if (!e) return s;
  if (s === e) return s;
  return `${s} – ${e}`;
}

/** Sort key for reverse-chronological ordering: current roles first, then latest end, then latest start. */
export function chronoKey(r: { startDate?: string | null; endDate?: string | null; isCurrent?: boolean | null }): string {
  const end = r.isCurrent ? "9999-99" : (r.endDate ?? r.startDate ?? "0000");
  return `${end.padEnd(10, "0")}|${(r.startDate ?? "0000").padEnd(10, "0")}`;
}

export function sortReverseChrono<T extends { startDate?: string | null; endDate?: string | null; isCurrent?: boolean | null }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (chronoKey(a) < chronoKey(b) ? 1 : chronoKey(a) > chronoKey(b) ? -1 : 0));
}
