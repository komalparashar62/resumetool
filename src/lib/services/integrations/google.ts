import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "../../db";
import { decrypt, maskSecret } from "../../crypto";
import { AppError, badRequest, notConfigured } from "../../errors";
import { newId, nowIso, truncate } from "../../util";
import { audit } from "../../audit";
import { getOwned } from "../ownership";
import { getUserSettings, updateUserSettings } from "../settings";
import { getConnection, upsertConnection, type ConnectionRow } from "./connections";
import {
  CALENDAR_API,
  GMAIL_API,
  GMAIL_RECRUITING_QUERY,
  GOOGLE_REVOKE_ENDPOINT,
  GOOGLE_SCOPES,
  GOOGLE_TOKEN_ENDPOINT,
  buildCalendarEvent,
  buildGoogleAuthUrl,
  classifyRecruitingMessage,
  createOAuthState,
  googleRedirectUri,
  isValidTimeZone,
  matchMessageToJob,
  missingScopes,
  parseGmailMessage,
  parseTokenResponse,
  type GoogleTokens,
} from "../../integrations/google";
import { EMAIL_SYNC_INTERVAL_MS } from "../../discover/schedule";

/** Everything secret lives in one encrypted blob on provider_connections.encrypted_secret. */
interface GoogleSecret {
  clientSecret?: string | null;
  accessToken?: string | null;
  refreshToken?: string | null;
  expiresAt?: string | null;
}

function readBlob(row: ConnectionRow | null): GoogleSecret {
  if (!row?.encryptedSecret) return {};
  try {
    return JSON.parse(decrypt(row.encryptedSecret)) as GoogleSecret;
  } catch {
    return {};
  }
}

type ConnPatch = { config?: Record<string, unknown>; status?: string; scopes?: string[]; consentAt?: string | null; lastTestedAt?: string | null; lastError?: string | null };

function writeBlob(userId: string, blob: GoogleSecret, extra: ConnPatch = {}) {
  const clean: GoogleSecret = Object.fromEntries(Object.entries(blob).filter(([, v]) => v !== null && v !== undefined && v !== ""));
  return upsertConnection(userId, { kind: "google", provider: "google", ...extra, secret: Object.keys(clean).length ? JSON.stringify(clean) : null });
}

export function getGoogleClient(userId: string): { clientId: string; clientSecret: string; origin: "settings" | "env" } | null {
  const row = getConnection(userId, "google");
  const id = typeof row?.config?.clientId === "string" ? (row.config.clientId as string) : "";
  const secret = readBlob(row).clientSecret ?? "";
  if (id && secret) return { clientId: id, clientSecret: secret, origin: "settings" };
  if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) return { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET, origin: "env" };
  return null;
}

export function isGoogleConnected(userId: string): boolean {
  const row = getConnection(userId, "google");
  return !!row && row.status === "connected" && !!readBlob(row).refreshToken;
}

export function googleStatus(userId: string) {
  const row = getConnection(userId, "google");
  const client = getGoogleClient(userId);
  const blob = readBlob(row);
  const connected = !!row && row.status === "connected" && !!blob.refreshToken;
  const cfg = row?.config ?? {};
  let blocker: null | "missing_client_credentials" | "not_connected" | "reconnect_required" = null;
  let blockerMessage: string | null = null;
  if (!client) {
    blocker = "missing_client_credentials";
    blockerMessage = "Google is not configured: missing OAuth client ID and/or client secret. Enter them below or set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.";
  } else if (row?.status === "error" && !connected) {
    blocker = "reconnect_required";
    blockerMessage = `Google access needs to be reconnected${row.lastError ? `: ${row.lastError}` : "."}`;
  } else if (!connected) {
    blocker = "not_connected";
    blockerMessage = "Google client is configured but your account is not connected. Click Connect Google to grant consent.";
  }
  return {
    clientConfigured: !!client,
    clientOrigin: client?.origin ?? null,
    clientId: client?.clientId ?? null,
    clientSecretMasked: client ? maskSecret(client.clientSecret) : null,
    redirectUri: googleRedirectUri(),
    requestedScopes: [...GOOGLE_SCOPES],
    connected,
    status: row?.status ?? "not_configured",
    scopes: connected ? (row?.scopes ?? []) : [],
    missingScopes: connected ? missingScopes(row?.scopes ?? []) : [],
    consentAt: row?.consentAt ?? null,
    lastSyncAt: (cfg.lastSyncAt as string | undefined) ?? null,
    nextSyncAt: connected && getUserSettings(userId).periodicEmailSyncOptIn ? ((cfg.nextSyncAt as string | undefined) ?? null) : null,
    lastSyncCount: (cfg.lastSyncCount as number | undefined) ?? null,
    lastSyncError: (cfg.lastSyncError as string | undefined) ?? null,
    lastError: row?.lastError ?? null,
    periodicSyncOptIn: getUserSettings(userId).periodicEmailSyncOptIn === true,
    blocker,
    blockerMessage,
  };
}

export function saveGoogleClient(userId: string, input: { clientId: string; clientSecret?: string | null }) {
  const row = getConnection(userId, "google");
  const blob = readBlob(row);
  if (input.clientSecret) blob.clientSecret = input.clientSecret;
  if (!blob.clientSecret) throw badRequest("Enter the OAuth client secret.");
  writeBlob(userId, blob, { config: { ...(row?.config ?? {}), clientId: input.clientId }, status: row?.status ?? "untested" });
  audit(userId, "integrations.google.client_saved", "provider_connection", null, {});
  return googleStatus(userId);
}

/** Remove the stored client credentials entirely (revokes tokens first). */
export async function removeGoogleClient(userId: string) {
  await disconnectGoogle(userId);
  getDb()
    .delete(schema.providerConnections)
    .where(and(eq(schema.providerConnections.userId, userId), eq(schema.providerConnections.provider, "google")))
    .run();
  return googleStatus(userId);
}

export function startGoogleOAuth(userId: string): { url: string; state: string } {
  const client = getGoogleClient(userId);
  if (!client) throw notConfigured("Google", "Google is not configured: missing OAuth client ID and/or client secret (Settings → Integrations).");
  const state = createOAuthState();
  return { url: buildGoogleAuthUrl({ clientId: client.clientId, redirectUri: googleRedirectUri(), state }), state };
}

async function tokenRequest(params: Record<string, string>): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new AppError("provider_unavailable", "Could not reach Google's token endpoint (network error).", 502, { provider: "google" });
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const code = typeof data.error === "string" ? data.error : `http_${res.status}`;
    throw new AppError(code === "invalid_grant" ? "google_reauth_required" : "provider_auth_failed", `Google token request failed (${code}${typeof data.error_description === "string" ? `: ${data.error_description}` : ""}).`, 502, { provider: "google" });
  }
  return data;
}

/** Exchange an authorization code for tokens and store them encrypted. */
export async function completeGoogleOAuth(userId: string, code: string) {
  const client = getGoogleClient(userId);
  if (!client) throw notConfigured("Google");
  const data = await tokenRequest({ code, client_id: client.clientId, client_secret: client.clientSecret, redirect_uri: googleRedirectUri(), grant_type: "authorization_code" });
  const tokens = parseTokenResponse(data);
  if (!tokens.refreshToken) throw new AppError("provider_auth_failed", "Google did not return a refresh token. Remove CareerOS from your Google account permissions and connect again.", 502);
  const row = getConnection(userId, "google");
  const blob = readBlob(row);
  const now = nowIso();
  writeBlob(userId, { ...blob, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, expiresAt: tokens.expiresAt }, { status: "connected", scopes: tokens.scope, consentAt: now, lastTestedAt: now, lastError: null, config: { ...(row?.config ?? {}), lastSyncError: null } });
  audit(userId, "integrations.google.connected", "provider_connection", null, { scopes: tokens.scope });
  return googleStatus(userId);
}

/** A valid access token, refreshing when expired. Marks the connection as errored when refresh is refused. */
export async function getGoogleAccessToken(userId: string): Promise<string> {
  const row = getConnection(userId, "google");
  const client = getGoogleClient(userId);
  if (!client) throw notConfigured("Google", "Google is not configured: missing OAuth client ID and/or client secret.");
  const blob = readBlob(row);
  if (!row || row.status !== "connected" || !blob.refreshToken) throw notConfigured("Google", "Google is not connected. Connect your Google account in Settings → Integrations.");
  if (blob.accessToken && blob.expiresAt && Date.parse(blob.expiresAt) > Date.now() + 30_000) return blob.accessToken;
  let tokens: GoogleTokens;
  try {
    tokens = parseTokenResponse(await tokenRequest({ client_id: client.clientId, client_secret: client.clientSecret, refresh_token: blob.refreshToken, grant_type: "refresh_token" }), new Date(), blob.refreshToken);
  } catch (e) {
    if (e instanceof AppError && e.code === "google_reauth_required") {
      writeBlob(userId, { clientSecret: blob.clientSecret }, { status: "error", lastError: "Google refused the refresh token (access revoked or expired). Connect again." });
    }
    throw e;
  }
  writeBlob(userId, { ...blob, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, expiresAt: tokens.expiresAt }, {});
  return tokens.accessToken;
}

/** Revoke at Google (best effort), delete all tokens and stop periodic sync. Client credentials are kept for reconnecting. */
export async function disconnectGoogle(userId: string) {
  const row = getConnection(userId, "google");
  if (!row) return { revoked: false, revokeError: null as string | null };
  const blob = readBlob(row);
  const token = blob.refreshToken ?? blob.accessToken;
  let revoked = false;
  let revokeError: string | null = null;
  if (token) {
    try {
      const res = await fetch(`${GOOGLE_REVOKE_ENDPOINT}?token=${encodeURIComponent(token)}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(15000) });
      revoked = res.ok;
      if (!res.ok) revokeError = `Google revoke returned HTTP ${res.status}; tokens were deleted locally anyway.`;
    } catch {
      revokeError = "Could not reach Google to revoke; tokens were deleted locally. You can also remove access at myaccount.google.com/permissions.";
    }
  }
  const cfg = { ...(row.config ?? {}) };
  delete cfg.nextSyncAt;
  writeBlob(userId, { clientSecret: blob.clientSecret }, { status: "revoked", scopes: [], consentAt: null, lastError: null, config: cfg });
  if (getUserSettings(userId).periodicEmailSyncOptIn) updateUserSettings(userId, { periodicEmailSyncOptIn: false });
  audit(userId, "integrations.google.disconnected", "provider_connection", null, { revoked });
  return { revoked, revokeError };
}

async function googleGet(token: string, url: string): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
  } catch {
    throw new AppError("provider_unavailable", "Could not reach Google (network error).", 502, { provider: "google" });
  }
  if (res.status === 401 || res.status === 403) throw new AppError("provider_auth_failed", `Google denied access (HTTP ${res.status}). Check granted permissions or reconnect.`, 502, { provider: "google" });
  if (!res.ok) throw new AppError("provider_error", `Google API returned HTTP ${res.status}.`, 502, { provider: "google" });
  return res.json();
}

function matchableJobs(userId: string) {
  return getDb()
    .select({ id: schema.jobs.id, companyName: schema.jobs.companyName, domain: schema.companies.domain, companyRecordName: schema.companies.name })
    .from(schema.jobs)
    .leftJoin(schema.companies, eq(schema.jobs.companyId, schema.companies.id))
    .where(and(eq(schema.jobs.userId, userId), isNull(schema.jobs.archivedAt)))
    .all()
    .map((j) => ({ id: j.id, companyName: j.companyName ?? j.companyRecordName ?? null, domain: j.domain ?? null }));
}

/**
 * Gmail sync: list recent recruiting-related messages, fetch METADATA ONLY (From, Subject, Date, snippet),
 * match them to saved jobs and create pending sync suggestions. Never changes statuses or creates events.
 */
export async function syncGmail(userId: string, opts: { trigger: "manual" | "scheduler"; maxMessages?: number } = { trigger: "manual" }) {
  const db = getDb();
  const runId = newId();
  const startedAt = nowIso();
  db.insert(schema.scheduledRuns).values({ id: runId, userId, kind: "email_sync", refId: null, status: "running", startedAt, result: { trigger: opts.trigger } }).run();
  try {
    const token = await getGoogleAccessToken(userId);
    const list = await googleGet(token, `${GMAIL_API}/messages?q=${encodeURIComponent(GMAIL_RECRUITING_QUERY)}&maxResults=${opts.maxMessages ?? 25}`);
    const ids: string[] = (list?.messages ?? []).map((m: { id: string }) => m.id).filter(Boolean);
    const jobs = matchableJobs(userId);
    let matched = 0;
    let created = 0;
    for (const id of ids) {
      const existing = db
        .select({ id: schema.syncSuggestions.id })
        .from(schema.syncSuggestions)
        .where(and(eq(schema.syncSuggestions.userId, userId), eq(schema.syncSuggestions.provider, "gmail"), eq(schema.syncSuggestions.externalId, id)))
        .get();
      if (existing) continue;
      const raw = await googleGet(token, `${GMAIL_API}/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`);
      const msg = parseGmailMessage(raw);
      const m = matchMessageToJob(msg, jobs);
      if (!m) continue; // unmatched messages are not stored (data minimisation)
      matched++;
      const kind = classifyRecruitingMessage(msg.subject, msg.snippet);
      const job = jobs.find((j) => j.id === m.jobId);
      const label = kind === "interview_event" ? "Possible interview scheduling" : kind === "status_update" ? "Possible application status update" : "Possible recruiter message";
      const res = db
        .insert(schema.syncSuggestions)
        .values({
          id: newId(),
          userId,
          provider: "gmail",
          kind,
          externalId: msg.id,
          summary: truncate(`${label}: "${msg.subject}" from ${msg.fromName ?? msg.fromEmail ?? "unknown sender"}${job?.companyName ? ` — matches ${job.companyName}` : ""}`, 300),
          payload: { from: msg.fromName, fromEmail: msg.fromEmail, subject: msg.subject, date: msg.date, snippet: truncate(msg.snippet, 400), matchedBy: m.matchedBy, threadId: msg.threadId },
          jobId: m.jobId,
          status: "pending",
          createdAt: nowIso(),
        })
        .onConflictDoNothing()
        .run();
      created += res.changes;
    }
    const row = getConnection(userId, "google");
    const finished = nowIso();
    upsertConnection(userId, { kind: "google", provider: "google", config: { ...(row?.config ?? {}), lastSyncAt: finished, lastSyncCount: created, lastSyncError: null, nextSyncAt: new Date(Date.now() + EMAIL_SYNC_INTERVAL_MS).toISOString() } });
    const result = { trigger: opts.trigger, listed: ids.length, matched, created };
    db.update(schema.scheduledRuns).set({ status: "succeeded", finishedAt: finished, result }).where(eq(schema.scheduledRuns.id, runId)).run();
    return result;
  } catch (e) {
    const msg = (e instanceof AppError ? e.message : (e as Error)?.message ?? String(e)).slice(0, 500);
    const row = getConnection(userId, "google");
    if (row) upsertConnection(userId, { kind: "google", provider: "google", config: { ...(row.config ?? {}), lastSyncError: msg, nextSyncAt: new Date(Date.now() + EMAIL_SYNC_INTERVAL_MS).toISOString() } });
    db.update(schema.scheduledRuns).set({ status: "failed", finishedAt: nowIso(), error: msg }).where(eq(schema.scheduledRuns.id, runId)).run();
    throw e;
  }
}

// ── Calendar ─────────────────────────────────────────────────────────────

export function previewInterviewEvent(userId: string, interviewId: string, timeZone?: string | null) {
  const iv = getOwned(schema.interviews, interviewId, userId, "Interview");
  const job = getOwned(schema.jobs, iv.jobId, userId, "Job");
  if (timeZone && !isValidTimeZone(timeZone)) throw badRequest(`Unknown time zone ${timeZone}`);
  try {
    const event = buildCalendarEvent(iv, job, timeZone);
    return { event, existingEventId: iv.calendarEventId, timeZoneSource: timeZone ? "override" : iv.timezone ? "interview" : "default_utc" };
  } catch (e) {
    throw badRequest((e as Error).message);
  }
}

/** Create or update the Google Calendar event — only called after the user confirmed the preview. */
export async function pushInterviewEvent(userId: string, interviewId: string, opts: { timeZone?: string | null } = {}) {
  const { event, existingEventId } = previewInterviewEvent(userId, interviewId, opts.timeZone);
  const token = await getGoogleAccessToken(userId);
  const url = existingEventId ? `${CALENDAR_API}/${encodeURIComponent(existingEventId)}` : CALENDAR_API;
  let res: Response;
  try {
    res = await fetch(url, {
      method: existingEventId ? "PATCH" : "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ ...event, location: event.location ?? undefined }),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new AppError("provider_unavailable", "Could not reach Google Calendar (network error).", 502, { provider: "google" });
  }
  if (res.status === 401 || res.status === 403) throw new AppError("provider_auth_failed", `Google Calendar denied access (HTTP ${res.status}). Reconnect and grant calendar permission.`, 502, { provider: "google" });
  if (!res.ok) throw new AppError("provider_error", `Google Calendar returned HTTP ${res.status}.`, 502, { provider: "google" });
  const data = (await res.json()) as { id?: string; htmlLink?: string };
  if (!data.id) throw new AppError("provider_error", "Google Calendar did not return an event id.", 502);
  getDb().update(schema.interviews).set({ calendarEventId: data.id, updatedAt: nowIso() }).where(and(eq(schema.interviews.id, interviewId), eq(schema.interviews.userId, userId))).run();
  audit(userId, existingEventId ? "integrations.calendar.updated" : "integrations.calendar.created", "interview", interviewId, {});
  return { eventId: data.id, htmlLink: data.htmlLink ?? null, updated: !!existingEventId, event };
}

export function periodicSyncUsers(): string[] {
  return getDb()
    .select({ userId: schema.providerConnections.userId })
    .from(schema.providerConnections)
    .where(and(eq(schema.providerConnections.provider, "google"), eq(schema.providerConnections.status, "connected")))
    .all()
    .map((r) => r.userId);
}

export function googleNextSyncAt(userId: string): string | null {
  const row = getConnection(userId, "google");
  return (row?.config?.nextSyncAt as string | undefined) ?? null;
}

