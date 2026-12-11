/**
 * Minimal RFC 5545 iCalendar builder for a single event. Pure (no DB/network), works without any
 * calendar credentials. Times are emitted in UTC ("Z" form); the original IANA zone is recorded in the
 * description and as a non-standard X-property so no VTIMEZONE block is needed.
 */

export interface IcsEventInput {
  uid: string;
  title: string;
  start: string | Date; // UTC instant
  end?: string | Date | null; // UTC instant; omitted → no DTEND (zero-duration per RFC 5545 §3.6.1)
  timezone?: string | null; // original IANA zone (informational)
  description?: string | null;
  location?: string | null;
  url?: string | null;
  stamp?: string | Date; // DTSTAMP (defaults to now)
}

/** Format an instant as an iCalendar UTC DATE-TIME: YYYYMMDDTHHMMSSZ. */
export function icsDateTime(v: string | Date): string {
  const d = v instanceof Date ? v : new Date(v);
  if (isNaN(d.getTime())) throw new Error(`Invalid date: ${String(v)}`);
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** Escape a TEXT value (RFC 5545 §3.3.11): backslash, semicolon, comma and newlines. */
export function escapeIcsText(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/**
 * Fold a content line to at most 75 octets per physical line (RFC 5545 §3.1). Continuation lines start
 * with a single space. Never splits a multi-byte UTF-8 character.
 */
export function foldIcsLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let curBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (curBytes + b > limit) {
      out.push(cur);
      cur = "";
      curBytes = 0;
      limit = 74; // continuation lines carry a leading space
    }
    cur += ch;
    curBytes += b;
  }
  if (cur) out.push(cur);
  return out.join("\r\n ");
}

/** Build a complete VCALENDAR document with one VEVENT. Lines end with CRLF. */
export function buildIcs(input: IcsEventInput): string {
  if (!input.uid?.trim()) throw new Error("uid is required");
  if (!input.title?.trim()) throw new Error("title is required");
  const start = icsDateTime(input.start);
  const end = input.end ? icsDateTime(input.end) : null;
  if (end && end < start) throw new Error("end must not be before start");
  const descParts = [input.description?.trim(), input.timezone ? `Original time zone: ${input.timezone}` : null].filter(Boolean) as string[];
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//CareerOS//Application Tracker//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${escapeIcsText(input.uid)}`,
    `DTSTAMP:${icsDateTime(input.stamp ?? new Date())}`,
    `DTSTART:${start}`,
    ...(end ? [`DTEND:${end}`] : []),
    `SUMMARY:${escapeIcsText(input.title.trim())}`,
    ...(descParts.length ? [`DESCRIPTION:${escapeIcsText(descParts.join("\n\n"))}`] : []),
    ...(input.location?.trim() ? [`LOCATION:${escapeIcsText(input.location.trim())}`] : []),
    ...(input.url?.trim() ? [`URL:${input.url.trim().replace(/[\r\n]/g, "")}`] : []),
    ...(input.timezone ? [`X-CAREEROS-ORIGINAL-TZID:${escapeIcsText(input.timezone)}`] : []),
    "STATUS:CONFIRMED",
    "TRANSP:OPAQUE",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(foldIcsLine).join("\r\n") + "\r\n";
}
