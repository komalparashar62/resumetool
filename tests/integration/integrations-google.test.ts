import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import { NextRequest } from "next/server";
import { createTestUser, actAs, callRoute, db, schema } from "../helpers";
import { and, eq } from "drizzle-orm";
import { newId, nowIso } from "@/lib/util";
import { decrypt } from "@/lib/crypto";
import * as integrationsRoute from "@/app/api/integrations/route";
import * as googleRoute from "@/app/api/integrations/google/route";
import * as connectRoute from "@/app/api/integrations/google/connect/route";
import * as callbackRoute from "@/app/api/integrations/google/callback/route";
import * as syncRoute from "@/app/api/integrations/google/sync/route";
import * as calendarRoute from "@/app/api/integrations/google/calendar/route";
import * as suggestionsRoute from "@/app/api/sync-suggestions/route";
import * as suggestionIdRoute from "@/app/api/sync-suggestions/[id]/route";
import * as schedulerRoute from "@/app/api/scheduler/route";
import { runDueWork } from "@/lib/services/scheduler";
import { OAUTH_STATE_COOKIE } from "@/lib/integrations/google";

type Stub = (url: string, init: RequestInit) => { status: number; body: unknown };
function stubFetch(handler: Stub) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any, init: any) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const r = handler(url, init ?? {});
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } });
  });
}
async function callWithCookie(handler: any, url: string, cookie: string | null) {
  const req = new NextRequest(new URL(url, "http://localhost:3000"), { headers: cookie ? { cookie } : {} });
  return handler(req, { params: Promise.resolve({}) }) as Promise<Response>;
}

const gmailList = { messages: [{ id: "m1" }, { id: "m2" }, { id: "m3" }] };
const gmailMsgs: Record<string, unknown> = {
  m1: { id: "m1", threadId: "t1", snippet: "We would like to schedule an interview", payload: { headers: [{ name: "From", value: "Jane <jane@acme.com>" }, { name: "Subject", value: "Interview availability" }, { name: "Date", value: "Tue, 01 Dec 2026 10:00:00 +0000" }] } },
  m2: { id: "m2", threadId: "t2", snippet: "Thank you for applying to Globex", payload: { headers: [{ name: "From", value: "no-reply@greenhouse.io" }, { name: "Subject", value: "Your application to Globex" }] } },
  m3: { id: "m3", threadId: "t3", snippet: "Weekly newsletter", payload: { headers: [{ name: "From", value: "news@unrelated.org" }, { name: "Subject", value: "News" }] } },
};

describe("Google Gmail + Calendar (FR-28)", () => {
  const a = createTestUser("Alice");
  const b = createTestUser("Bob");
  let acmeJob: string;
  let globexJob: string;
  let interviewId: string;
  beforeAll(() => {
    const now = nowIso();
    const companyId = newId();
    db().insert(schema.companies).values({ id: companyId, userId: a.user.id, name: "Acme", normalizedName: "acme", domain: "acme.com", createdAt: now, updatedAt: now }).run();
    acmeJob = newId();
    globexJob = newId();
    db().insert(schema.jobs).values({ id: acmeJob, userId: a.user.id, companyId, title: "Data Engineer", companyName: "Acme", status: "applied", createdAt: now, updatedAt: now }).run();
    db().insert(schema.jobs).values({ id: globexJob, userId: a.user.id, title: "Analyst", companyName: "Globex", status: "applied", createdAt: now, updatedAt: now }).run();
    interviewId = newId();
    db().insert(schema.interviews).values({ id: interviewId, userId: a.user.id, jobId: acmeJob, roundName: "Technical", scheduledAt: "2026-12-15T14:00:00.000Z", timezone: "Europe/London", durationMinutes: 45, createdAt: now, updatedAt: now }).run();
    actAs(a.token);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    actAs(a.token);
  });

  it("reports the exact blocker when Google is not configured; manual paths need no credentials", async () => {
    const s = await callRoute(integrationsRoute.GET as any);
    expect(s.data.google.blocker).toBe("missing_client_credentials");
    expect(s.data.google.blockerMessage).toMatch(/client ID/);
    const sync = await callRoute(syncRoute.POST as any, { body: {} });
    expect(sync.status).toBe(424);
    const preview = await callRoute(calendarRoute.POST as any, { body: { interviewId } });
    expect(preview.status).toBe(200); // preview works without Google
    expect(preview.data.preview.event.start).toEqual({ dateTime: "2026-12-15T14:00:00.000Z", timeZone: "Europe/London" });
    const push = await callRoute(calendarRoute.POST as any, { body: { interviewId, confirm: true } });
    expect(push.status).toBe(424);
  });

  it("OAuth: connect sets an httpOnly state cookie; callback rejects state mismatch and stores encrypted tokens on success", async () => {
    await callRoute(googleRoute.PUT as any, { method: "PUT", body: { clientId: "1234567890-abc.apps.googleusercontent.com", clientSecret: "client-secret-xyz" } });
    const st = await callRoute(integrationsRoute.GET as any);
    expect(st.data.google.blocker).toBe("not_connected");
    expect(JSON.stringify(st.data)).not.toContain("client-secret-xyz");

    const res = await callWithCookie(connectRoute.GET, "/api/integrations/google/connect", null);
    expect(res.status).toBeGreaterThanOrEqual(300);
    const loc = new URL(res.headers.get("location")!);
    expect(loc.host).toBe("accounts.google.com");
    const state = loc.searchParams.get("state")!;
    const setCookie = res.headers.get("set-cookie")!;
    expect(setCookie).toContain(`${OAUTH_STATE_COOKIE}=${state}`);
    expect(setCookie.toLowerCase()).toContain("httponly");

    const fetchSpy = stubFetch(() => ({ status: 200, body: { access_token: "ya29.ACCESS", refresh_token: "1//REFRESH", expires_in: 3600, scope: "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/calendar.events" } }));
    const bad = await callWithCookie(callbackRoute.GET, `/api/integrations/google/callback?code=c&state=${state}`, `${OAUTH_STATE_COOKIE}=${"x".repeat(state.length)}`);
    expect(bad.headers.get("location")).toContain("google_error");
    expect(fetchSpy).not.toHaveBeenCalled();
    const ok = await callWithCookie(callbackRoute.GET, `/api/integrations/google/callback?code=c&state=${state}`, `${OAUTH_STATE_COOKIE}=${state}`);
    expect(ok.headers.get("location")).toContain("google=connected");
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://oauth2.googleapis.com/token");
    expect(String(init.body)).toContain("grant_type=authorization_code");
    const row = db().select().from(schema.providerConnections).where(and(eq(schema.providerConnections.userId, a.user.id), eq(schema.providerConnections.provider, "google"))).get()!;
    expect(row.status).toBe("connected");
    expect(row.encryptedSecret).not.toContain("REFRESH");
    expect(JSON.parse(decrypt(row.encryptedSecret!)).refreshToken).toBe("1//REFRESH");
    const status = await callRoute(integrationsRoute.GET as any);
    expect(status.data.google.connected).toBe(true);
    expect(status.data.google.missingScopes).toEqual([]);
    expect(JSON.stringify(status.data)).not.toContain("ya29.ACCESS");
  });

  it("Gmail sync fetches metadata only and creates suggestions; accepting requires an explicit action", async () => {
    const spy = stubFetch((url) => {
      if (url.includes("/messages?")) return { status: 200, body: gmailList };
      const m = url.match(/messages\/([^?]+)\?/);
      if (m) return { status: 200, body: gmailMsgs[m[1]] };
      return { status: 404, body: {} };
    });
    const r = await callRoute(syncRoute.POST as any, { body: {} });
    expect(r.status).toBe(200);
    expect(r.data.result).toMatchObject({ listed: 3, matched: 2, created: 2 });
    for (const [url] of spy.mock.calls.filter(([u]) => String(u).includes("/messages/"))) expect(String(url)).toContain("format=metadata");
    const sugg = r.data.suggestions;
    const interview = sugg.find((s: any) => s.externalId === "m1");
    expect(interview).toMatchObject({ kind: "interview_event", jobId: acmeJob, status: "pending" });
    expect(sugg.find((s: any) => s.externalId === "m2")).toMatchObject({ kind: "status_update", jobId: globexJob });
    // Nothing changed silently
    expect(db().select().from(schema.jobs).where(eq(schema.jobs.id, acmeJob)).get()!.status).toBe("applied");
    expect(db().select().from(schema.applicationEvents).where(eq(schema.applicationEvents.jobId, acmeJob)).all()).toHaveLength(0);
    expect(db().select().from(schema.interviews).where(eq(schema.interviews.jobId, acmeJob)).all()).toHaveLength(1);
    // Re-sync is idempotent
    const again = await callRoute(syncRoute.POST as any, { body: {} });
    expect(again.data.result.created).toBe(0);

    expect((await callRoute(suggestionIdRoute.PATCH as any, { method: "PATCH", params: { id: interview.id }, body: { action: "accept" } })).status).toBe(400);
    const acc = await callRoute(suggestionIdRoute.PATCH as any, { method: "PATCH", params: { id: interview.id }, body: { action: "accept", apply: { type: "set_status", status: "interviewing" } } });
    expect(acc.status).toBe(200);
    expect(db().select().from(schema.jobs).where(eq(schema.jobs.id, acmeJob)).get()!.status).toBe("interviewing");
    const other = sugg.find((s: any) => s.externalId === "m2");
    await callRoute(suggestionIdRoute.PATCH as any, { method: "PATCH", params: { id: other.id }, body: { action: "accept", apply: { type: "add_note", text: "Confirmation email received" } } });
    const notes = db().select().from(schema.applicationEvents).where(and(eq(schema.applicationEvents.jobId, globexJob), eq(schema.applicationEvents.type, "note"))).all();
    expect(notes).toHaveLength(1);
    expect(db().select().from(schema.jobs).where(eq(schema.jobs.id, globexJob)).get()!.status).toBe("applied");
    expect((await callRoute(suggestionsRoute.GET as any)).data.suggestions).toHaveLength(0);

    actAs(b.token);
    expect((await callRoute(suggestionIdRoute.PATCH as any, { method: "PATCH", params: { id: other.id }, body: { action: "dismiss" } })).status).toBe(404);
    expect((await callRoute(calendarRoute.POST as any, { body: { interviewId } })).status).toBe(404);
  });

  it("Calendar: preview then explicit confirm creates the event and stores calendarEventId", async () => {
    const spy = stubFetch((url, init) => (url.startsWith("https://www.googleapis.com/calendar/v3/calendars/primary/events") && init.method === "POST" ? { status: 200, body: { id: "evt123", htmlLink: "https://calendar.google.com/event?eid=1" } } : { status: 404, body: {} }));
    const preview = await callRoute(calendarRoute.POST as any, { body: { interviewId, timeZone: "America/New_York" } });
    expect(preview.data.preview.event.start.timeZone).toBe("America/New_York");
    expect(spy).not.toHaveBeenCalled();
    const created = await callRoute(calendarRoute.POST as any, { body: { interviewId, timeZone: "America/New_York", confirm: true } });
    expect(created.status).toBe(200);
    expect(created.data.created.eventId).toBe("evt123");
    const body = JSON.parse(String((spy.mock.calls[0][1] as RequestInit).body));
    expect(body.end.dateTime).toBe("2026-12-15T14:45:00.000Z");
    expect(db().select().from(schema.interviews).where(eq(schema.interviews.id, interviewId)).get()!.calendarEventId).toBe("evt123");
    expect((await callRoute(calendarRoute.POST as any, { body: { interviewId, timeZone: "Mars/Olympus" } })).status).toBe(400);
  });

  it("disconnect revokes, removes tokens and stops periodic sync", async () => {
    await callRoute(schedulerRoute.PATCH as any, { method: "PATCH", body: { periodicEmailSyncOptIn: true } });
    let gmailCalls = 0;
    const spy = stubFetch((url) => {
      if (url.startsWith("https://gmail.googleapis.com")) {
        gmailCalls++;
        return { status: 200, body: { messages: [] } };
      }
      return { status: 200, body: {} };
    });
    const due = await runDueWork(new Date(Date.now() + 7 * 3600_000));
    expect(due.emailSyncs.find((x) => x.userId === a.user.id)?.status).toBe("succeeded");
    expect(gmailCalls).toBe(1);

    const d = await callRoute(googleRoute.DELETE as any, { method: "DELETE" });
    expect(d.status).toBe(200);
    expect(d.data.revoked).toBe(true);
    expect(spy.mock.calls.some(([u]) => String(u).startsWith("https://oauth2.googleapis.com/revoke"))).toBe(true);
    const row = db().select().from(schema.providerConnections).where(and(eq(schema.providerConnections.userId, a.user.id), eq(schema.providerConnections.provider, "google"))).get()!;
    expect(row.status).toBe("revoked");
    const blob = row.encryptedSecret ? JSON.parse(decrypt(row.encryptedSecret)) : {};
    expect(blob.refreshToken).toBeUndefined();
    expect(blob.accessToken).toBeUndefined();
    expect(d.data.google.connected).toBe(false);
    expect(d.data.google.periodicSyncOptIn).toBe(false);
    await runDueWork(new Date(Date.now() + 30 * 3600_000));
    expect(gmailCalls).toBe(1);
    expect((await callRoute(syncRoute.POST as any, { body: {} })).status).toBe(424);
  });
});
