import { describe, it, expect, vi, afterEach } from "vitest";
import { buildCalendarEvent, buildGoogleAuthUrl, classifyRecruitingMessage, createOAuthState, googleRedirectUri, matchMessageToJob, parseGmailMessage, parseTokenResponse, verifyOAuthState, GOOGLE_SCOPES } from "@/lib/integrations/google";
import { createTestUser } from "../helpers";
import { getDb, schema } from "@/lib/db";
import { and, eq } from "drizzle-orm";
import { completeGoogleOAuth, googleStatus, saveGoogleClient } from "@/lib/services/integrations/google";
import { upsertConnection, getAdzunaCredentials, getSmtpConfig } from "@/lib/services/integrations/connections";

describe("Google OAuth helpers", () => {
  it("builds a minimum-scope offline consent URL with state", () => {
    const state = createOAuthState();
    const u = new URL(buildGoogleAuthUrl({ clientId: "cid.apps.googleusercontent.com", redirectUri: googleRedirectUri(), state }));
    expect(u.origin + u.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(u.searchParams.get("scope")!.split(" ")).toEqual(["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/calendar.events"]);
    expect(u.searchParams.get("access_type")).toBe("offline");
    expect(u.searchParams.get("prompt")).toBe("consent");
    expect(u.searchParams.get("response_type")).toBe("code");
    expect(u.searchParams.get("state")).toBe(state);
    expect(u.searchParams.get("redirect_uri")).toBe("http://127.0.0.1:3000/api/integrations/google/callback");
    expect(GOOGLE_SCOPES).toHaveLength(2);
  });
  it("verifies state in constant time and rejects missing/mismatched values", () => {
    const s = createOAuthState();
    expect(verifyOAuthState(s, s)).toBe(true);
    expect(verifyOAuthState(s, createOAuthState())).toBe(false);
    expect(verifyOAuthState(s, null)).toBe(false);
    expect(verifyOAuthState(null, s)).toBe(false);
    expect(verifyOAuthState("short", "short")).toBe(false);
  });
  it("parses token responses and keeps the previous refresh token on refresh", () => {
    const t = parseTokenResponse({ access_token: "a", expires_in: 3600, scope: "x y" }, new Date("2026-01-01T00:00:00Z"), "r-old");
    expect(t.refreshToken).toBe("r-old");
    expect(t.scope).toEqual(["x", "y"]);
    expect(t.expiresAt).toBe("2026-01-01T00:59:00.000Z");
  });
});

describe("Gmail metadata parsing and matching", () => {
  const raw = { id: "m1", threadId: "t1", snippet: "Hi, we&#39;d like to schedule an interview for the Data role", payload: { headers: [{ name: "From", value: '"Jane Recruiter" <jane@acme.com>' }, { name: "Subject", value: "Interview at Acme" }, { name: "Date", value: "Tue, 01 Dec 2026 10:00:00 +0000" }] } };
  it("extracts From/Subject/Date/snippet only", () => {
    const m = parseGmailMessage(raw);
    expect(m).toMatchObject({ id: "m1", fromName: "Jane Recruiter", fromEmail: "jane@acme.com", fromDomain: "acme.com", subject: "Interview at Acme", date: "2026-12-01T10:00:00.000Z" });
    expect(m.snippet).toContain("we'd like");
    expect(classifyRecruitingMessage(m.subject, m.snippet)).toBe("interview_event");
    expect(classifyRecruitingMessage("Your application", "Unfortunately we will not be moving forward")).toBe("status_update");
    expect(classifyRecruitingMessage("Opportunity", "Are you open to a chat?")).toBe("recruiter_message");
  });
  it("matches by company domain, then by whole-word name; generic/ATS domains match by name only", () => {
    const jobs = [
      { id: "j1", companyName: "Acme Ltd", domain: "acme.com" },
      { id: "j2", companyName: "Globex", domain: null },
    ];
    expect(matchMessageToJob(parseGmailMessage(raw), jobs)).toEqual({ jobId: "j1", matchedBy: "domain" });
    const viaAts = parseGmailMessage({ ...raw, payload: { headers: [{ name: "From", value: "no-reply@greenhouse.io" }, { name: "Subject", value: "Thank you for applying to Globex" }] } });
    expect(matchMessageToJob(viaAts, jobs)).toEqual({ jobId: "j2", matchedBy: "name" });
    const none = parseGmailMessage({ ...raw, snippet: "newsletter", payload: { headers: [{ name: "From", value: "x@gmail.com" }, { name: "Subject", value: "Hello" }] } });
    expect(matchMessageToJob(none, jobs)).toBeNull();
  });
  it("builds a calendar event preview with timezone and default duration", () => {
    const e = buildCalendarEvent({ roundName: "Technical", roundType: "technical", scheduledAt: "2026-12-10T15:00:00Z", timezone: "Europe/London", durationMinutes: null, location: "Video call", notes: null }, { title: "Data Engineer", companyName: "Acme" });
    expect(e.summary).toBe("Interview: Technical — Data Engineer at Acme");
    expect(e.start).toEqual({ dateTime: "2026-12-10T15:00:00.000Z", timeZone: "Europe/London" });
    expect(e.end.dateTime).toBe("2026-12-10T16:00:00.000Z");
    expect(() => buildCalendarEvent({ roundName: "x", roundType: null, scheduledAt: null, timezone: null, durationMinutes: null, location: null, notes: null }, { title: "t", companyName: null })).toThrow(/no scheduled/);
  });
});

describe("token and secret encryption", () => {
  afterEach(() => vi.restoreAllMocks());
  it("stores Google tokens, client secret, SMTP password and Adzuna key encrypted (no plaintext in DB)", async () => {
    const { user } = createTestUser();
    saveGoogleClient(user.id, { clientId: "client-id-123.apps.googleusercontent.com", clientSecret: "SUPER-CLIENT-SECRET" });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ access_token: "ya29.PLAIN-ACCESS", refresh_token: "1//PLAIN-REFRESH", expires_in: 3600, scope: GOOGLE_SCOPES.join(" ") }), { status: 200, headers: { "content-type": "application/json" } }));
    await completeGoogleOAuth(user.id, "auth-code");
    upsertConnection(user.id, { kind: "smtp", provider: "smtp", config: { host: "smtp.example.com", port: 587, secure: false, user: "me", from: "me@example.com" }, secret: "SMTP-PASSWORD" });
    upsertConnection(user.id, { kind: "jobs", provider: "adzuna", config: { appId: "app" }, secret: "ADZUNA-KEY-XYZ" });
    const rows = getDb().select().from(schema.providerConnections).where(eq(schema.providerConnections.userId, user.id)).all();
    const dump = JSON.stringify(rows);
    for (const plain of ["SUPER-CLIENT-SECRET", "ya29.PLAIN-ACCESS", "1//PLAIN-REFRESH", "SMTP-PASSWORD", "ADZUNA-KEY-XYZ"]) expect(dump).not.toContain(plain);
    const g = getDb().select().from(schema.providerConnections).where(and(eq(schema.providerConnections.userId, user.id), eq(schema.providerConnections.provider, "google"))).get()!;
    expect(g.status).toBe("connected");
    expect(g.encryptedSecret).toMatch(/^v1:/);
    // client-facing status never contains secrets
    const status = JSON.stringify(googleStatus(user.id));
    expect(status).not.toContain("SUPER-CLIENT-SECRET");
    expect(status).not.toContain("PLAIN-REFRESH");
    expect(getAdzunaCredentials(user.id)?.appKey).toBe("ADZUNA-KEY-XYZ");
    expect(getSmtpConfig(user.id)?.password).toBe("SMTP-PASSWORD");
  });
});
