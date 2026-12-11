/**
 * Pure Google OAuth / Gmail / Calendar helpers (no DB, no network) — unit-testable.
 * Minimum scopes: read-only Gmail and Calendar events. Tokens never leave the server.
 */
import crypto from "node:crypto";
import { normalizeName } from "../util";

export const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
export const GOOGLE_REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke";
export const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";
export const CALENDAR_API = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

export const GOOGLE_SCOPES = ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/calendar.events"] as const;
export const OAUTH_STATE_COOKIE = "careeros_google_oauth_state";
export const OAUTH_STATE_MAX_AGE_S = 600;

/** Recruiting-related Gmail search (metadata only is fetched for matches). */
export const GMAIL_RECRUITING_QUERY = 'newer_than:30d -category:promotions -category:social (interview OR application OR applied OR recruiter OR recruiting OR position OR role OR opportunity OR offer OR "next steps" OR candidate)';

export function googleRedirectUri(): string {
  return `${(process.env.APP_URL ?? "http://127.0.0.1:3000").replace(/\/+$/, "")}/api/integrations/google/callback`;
}

export function createOAuthState(): string {
  return crypto.randomBytes(24).toString("base64url");
}

/** Build the Google consent URL: offline access + forced consent so a refresh token is issued. */
export function buildGoogleAuthUrl(opts: { clientId: string; redirectUri: string; state: string; loginHint?: string | null }): string {
  const u = new URL(GOOGLE_AUTH_ENDPOINT);
  u.searchParams.set("client_id", opts.clientId);
  u.searchParams.set("redirect_uri", opts.redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", GOOGLE_SCOPES.join(" "));
  u.searchParams.set("access_type", "offline");
  u.searchParams.set("prompt", "consent");
  u.searchParams.set("include_granted_scopes", "true");
  u.searchParams.set("state", opts.state);
  if (opts.loginHint) u.searchParams.set("login_hint", opts.loginHint);
  return u.toString();
}

/** CSRF check: the `state` echoed by Google must equal the value stored in our httpOnly cookie (constant-time). */
export function verifyOAuthState(queryState: string | null | undefined, cookieState: string | null | undefined): boolean {
  if (!queryState || !cookieState) return false;
  const a = Buffer.from(queryState);
  const b = Buffer.from(cookieState);
  if (a.length !== b.length || a.length < 16) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface GoogleTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: string; // ISO
  scope: string[];
}

export function parseTokenResponse(data: Record<string, unknown>, now: Date = new Date(), previousRefresh: string | null = null): GoogleTokens {
  if (typeof data.access_token !== "string") throw new Error("Token response missing access_token");
  const expiresIn = typeof data.expires_in === "number" ? data.expires_in : 3600;
  return {
    accessToken: data.access_token,
    refreshToken: typeof data.refresh_token === "string" ? data.refresh_token : previousRefresh,
    expiresAt: new Date(now.getTime() + Math.max(60, expiresIn - 60) * 1000).toISOString(),
    scope: typeof data.scope === "string" ? data.scope.split(/\s+/).filter(Boolean) : [],
  };
}

export function missingScopes(granted: string[]): string[] {
  return GOOGLE_SCOPES.filter((s) => !granted.includes(s));
}

// ── Gmail ────────────────────────────────────────────────────────────────

export interface GmailMeta {
  id: string;
  threadId: string | null;
  fromName: string | null;
  fromEmail: string | null;
  fromDomain: string | null;
  subject: string;
  date: string | null;
  snippet: string;
}

export function parseGmailMessage(m: Record<string, any>): GmailMeta {
  const headers: { name: string; value: string }[] = m?.payload?.headers ?? [];
  const h = (n: string) => headers.find((x) => x.name?.toLowerCase() === n.toLowerCase())?.value ?? null;
  const from = h("From") ?? "";
  const emailMatch = from.match(/<([^>]+)>/) ?? from.match(/([^\s<>"]+@[^\s<>"]+)/);
  const fromEmail = emailMatch ? emailMatch[1].trim().toLowerCase() : null;
  const fromName = from.replace(/<[^>]+>/, "").replace(/"/g, "").trim() || null;
  const date = h("Date");
  const parsed = date ? new Date(date) : null;
  return {
    id: String(m.id),
    threadId: m.threadId ? String(m.threadId) : null,
    fromName,
    fromEmail,
    fromDomain: fromEmail ? fromEmail.split("@")[1] ?? null : null,
    subject: h("Subject") ?? "(no subject)",
    date: parsed && !isNaN(parsed.getTime()) ? parsed.toISOString() : null,
    snippet: decodeHtml(String(m.snippet ?? "")),
  };
}

function decodeHtml(s: string) {
  return s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

export type SuggestionKind = "recruiter_message" | "interview_event" | "status_update";

export function classifyRecruitingMessage(subject: string, snippet: string): SuggestionKind {
  const t = `${subject} ${snippet}`.toLowerCase();
  if (/\b(interview|phone screen|screening call|onsite|on-site|availability|schedule a (call|time|chat)|calendar invite|book a time)\b/.test(t)) return "interview_event";
  if (/\b(unfortunately|regret|not (be )?moving forward|other candidates|offer letter|pleased to offer|application (status|update|received)|thank you for (applying|your application)|we received your application)\b/.test(t)) return "status_update";
  return "recruiter_message";
}

const GENERIC_DOMAINS = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "yahoo.com", "icloud.com", "live.com", "aol.com", "proton.me", "protonmail.com"]);
const ATS_DOMAINS = [/greenhouse\.io$/, /lever\.co$/, /ashbyhq\.com$/, /myworkday(jobs)?\.com$/, /smartrecruiters\.com$/, /workable\.com$/, /icims\.com$/, /successfactors\.(com|eu)$/, /taleo\.net$/];

export interface MatchableJob {
  id: string;
  companyName: string | null;
  domain: string | null;
}

/** Match a message to a saved job by company domain or company name (whole-word). Returns null when uncertain. */
export function matchMessageToJob(msg: GmailMeta, jobs: MatchableJob[]): { jobId: string; matchedBy: "domain" | "name" } | null {
  const domain = msg.fromDomain?.toLowerCase() ?? null;
  const isGeneric = !domain || GENERIC_DOMAINS.has(domain) || ATS_DOMAINS.some((r) => r.test(domain));
  if (!isGeneric) {
    for (const j of jobs) {
      const d = j.domain?.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
      if (d && (domain === d || domain!.endsWith(`.${d}`))) return { jobId: j.id, matchedBy: "domain" };
    }
  }
  const hay = ` ${normalizeName(`${msg.fromName ?? ""} ${msg.subject} ${msg.snippet}`)} `;
  for (const j of jobs) {
    const n = j.companyName ? normalizeName(j.companyName) : "";
    if (n.length >= 3 && hay.includes(` ${n} `)) return { jobId: j.id, matchedBy: "name" };
  }
  return null;
}

// ── Calendar ─────────────────────────────────────────────────────────────

export interface CalendarEventPreview {
  summary: string;
  description: string;
  location: string | null;
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
}

/** Build the Calendar event body for an interview. Requires a scheduled time; default duration 60 minutes. */
export function buildCalendarEvent(
  interview: { roundName: string; roundType: string | null; scheduledAt: string | null; timezone: string | null; durationMinutes: number | null; location: string | null; notes: string | null },
  job: { title: string; companyName: string | null },
  overrideTimeZone?: string | null,
): CalendarEventPreview {
  if (!interview.scheduledAt) throw new Error("The interview has no scheduled date/time yet.");
  const start = new Date(interview.scheduledAt);
  if (isNaN(start.getTime())) throw new Error("The interview date/time is invalid.");
  const end = new Date(start.getTime() + (interview.durationMinutes && interview.durationMinutes > 0 ? interview.durationMinutes : 60) * 60_000);
  const timeZone = overrideTimeZone || interview.timezone || "UTC";
  return {
    summary: `Interview: ${interview.roundName} — ${job.title}${job.companyName ? ` at ${job.companyName}` : ""}`,
    description: [`Round: ${interview.roundName}${interview.roundType ? ` (${interview.roundType})` : ""}`, `Role: ${job.title}${job.companyName ? ` — ${job.companyName}` : ""}`, interview.notes ? `Notes: ${interview.notes}` : null, "Created from CareerOS after your confirmation."].filter(Boolean).join("\n"),
    location: interview.location,
    start: { dateTime: start.toISOString(), timeZone },
    end: { dateTime: end.toISOString(), timeZone },
  };
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
