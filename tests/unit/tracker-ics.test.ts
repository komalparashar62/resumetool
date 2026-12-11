import { describe, it, expect } from "vitest";
import { buildIcs, escapeIcsText, foldIcsLine, icsDateTime } from "@/lib/calendar/ics";
import { dateInZone, formatInZone, utcToZonedLocal, zonedLocalToUtc, isValidTimeZone, addDays } from "@/lib/calendar/timezone";

describe("timezone helpers", () => {
  it("converts wall-clock times in IANA zones to UTC (incl. DST)", () => {
    expect(zonedLocalToUtc("2026-01-15T09:30", "Europe/Berlin")).toBe("2026-01-15T08:30:00.000Z"); // CET +1
    expect(zonedLocalToUtc("2026-07-15T09:30", "Europe/Berlin")).toBe("2026-07-15T07:30:00.000Z"); // CEST +2
    expect(zonedLocalToUtc("2026-07-15T09:30", "America/New_York")).toBe("2026-07-15T13:30:00.000Z");
    expect(zonedLocalToUtc("2026-03-02T14:00", "Asia/Kolkata")).toBe("2026-03-02T08:30:00.000Z");
    expect(zonedLocalToUtc("2026-03-02T14:00", "UTC")).toBe("2026-03-02T14:00:00.000Z");
  });
  it("rejects invalid input and zones", () => {
    expect(zonedLocalToUtc("2026-13-01T10:00", "UTC")).toBeNull();
    expect(zonedLocalToUtc("tomorrow", "UTC")).toBeNull();
    expect(zonedLocalToUtc("2026-01-01T10:00", "Mars/Olympus")).toBeNull();
    expect(isValidTimeZone("Europe/London")).toBe(true);
    expect(isValidTimeZone("")).toBe(false);
  });
  it("round-trips UTC back to the original zone", () => {
    expect(utcToZonedLocal("2026-07-15T07:30:00.000Z", "Europe/Berlin")).toBe("2026-07-15T09:30");
    expect(formatInZone("2026-07-15T13:30:00.000Z", "America/New_York")).toBe("2026-07-15 09:30 (America/New_York)");
    expect(dateInZone(new Date("2026-07-15T23:30:00Z"), "Asia/Tokyo")).toBe("2026-07-16");
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
  });
});

describe("ICS builder", () => {
  it("formats UTC date-times", () => {
    expect(icsDateTime("2026-03-02T08:30:00.000Z")).toBe("20260302T083000Z");
  });
  it("escapes TEXT values", () => {
    expect(escapeIcsText("a,b;c\\d\nnext")).toBe("a\\,b\\;c\\\\d\\nnext");
  });
  it("folds long lines at 75 octets without splitting UTF-8 characters", () => {
    const line = "DESCRIPTION:" + "é".repeat(100);
    const folded = foldIcsLine(line);
    const parts = folded.split("\r\n");
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(75);
    for (const p of parts.slice(1)) expect(p.startsWith(" ")).toBe(true);
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join("")).toBe(line);
  });
  it("builds a valid VCALENDAR with UTC DTSTART/DTEND and CRLF line endings", () => {
    const ics = buildIcs({
      uid: "interview-1@careeros.local",
      title: "Interview: Final, round; with \"team\"",
      start: "2026-03-02T08:30:00.000Z",
      end: "2026-03-02T09:15:00.000Z",
      timezone: "Asia/Kolkata",
      description: "Line one\nLine two",
      location: "Room 4, HQ",
      stamp: "2026-01-01T00:00:00.000Z",
    });
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("DTSTART:20260302T083000Z\r\n");
    expect(ics).toContain("DTEND:20260302T091500Z\r\n");
    expect(ics).toContain("DTSTAMP:20260101T000000Z\r\n");
    expect(ics).toContain("SUMMARY:Interview: Final\\, round\\; with \"team\"\r\n");
    expect(ics).toContain("LOCATION:Room 4\\, HQ\r\n");
    expect(ics).toContain("X-CAREEROS-ORIGINAL-TZID:Asia/Kolkata");
    expect(ics.replace(/\r\n /g, "")).toContain("Original time zone: Asia/Kolkata");
    expect(ics.split("\r\n").filter(Boolean).every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/\n/);
  });
  it("omits DTEND when the duration is unknown and validates order", () => {
    const ics = buildIcs({ uid: "x", title: "T", start: "2026-03-02T08:30:00Z", stamp: "2026-01-01T00:00:00Z" });
    expect(ics).not.toContain("DTEND");
    expect(() => buildIcs({ uid: "x", title: "T", start: "2026-03-02T08:30:00Z", end: "2026-03-02T08:00:00Z" })).toThrow();
    expect(() => buildIcs({ uid: "", title: "T", start: "2026-03-02T08:30:00Z" })).toThrow();
  });
});
