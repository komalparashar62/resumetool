import "server-only";
import nodemailer from "nodemailer";
import { eq } from "drizzle-orm";
import { getDb, schema } from "../../db";
import { AppError, notConfigured } from "../../errors";
import { nowIso } from "../../util";
import { getUserSettings } from "../settings";
import { getConnection, getSmtpConfig, upsertConnection, type SmtpConfig } from "./connections";
import { POSTING_STATUS_LABEL, type PostingStatus } from "../../discover/types";

function transport(cfg: SmtpConfig) {
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: cfg.user ? { user: cfg.user, pass: cfg.password } : undefined,
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,
  });
}

function recipient(userId: string, cfg: SmtpConfig): string {
  if (cfg.alertTo) return cfg.alertTo;
  const u = getDb().select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, userId)).get();
  if (!u) throw new AppError("not_found", "User not found", 404);
  return u.email;
}

/** Send a message to the user's OWN alert address. CareerOS never emails third parties automatically. */
async function sendToSelf(userId: string, subject: string, text: string) {
  const cfg = getSmtpConfig(userId);
  if (!cfg) throw notConfigured("SMTP", "Email (SMTP) is not configured. Add host, port and sender in Settings → Integrations.");
  const to = recipient(userId, cfg);
  try {
    const info = await transport(cfg).sendMail({ from: cfg.from, to, subject, text });
    upsertConnection(userId, { kind: "smtp", provider: "smtp", status: "connected", lastTestedAt: nowIso(), lastError: null });
    return { to, messageId: (info as { messageId?: string })?.messageId ?? null };
  } catch (e) {
    const msg = `SMTP send failed: ${(e as Error).message}`.slice(0, 300);
    upsertConnection(userId, { kind: "smtp", provider: "smtp", status: "error", lastTestedAt: nowIso(), lastError: msg });
    throw new AppError("provider_unavailable", msg, 502, { provider: "smtp" });
  }
}

export async function sendSmtpTest(userId: string) {
  return sendToSelf(userId, "CareerOS test email", "This is a test message from CareerOS. Your SMTP settings work.\n\nCareerOS only sends job-alert emails to you, and only for saved searches where you enabled email alerts.");
}

export function emailAlertsAvailable(userId: string): { ok: boolean; reason: string | null } {
  if (!getUserSettings(userId).emailAlertsOptIn) return { ok: false, reason: "Email alerts are off in Settings → Integrations." };
  if (!getSmtpConfig(userId)) return { ok: false, reason: "SMTP is not configured." };
  const row = getConnection(userId, "smtp");
  if (row?.status === "revoked") return { ok: false, reason: "SMTP connection was removed." };
  return { ok: true, reason: null };
}

export interface AlertJob {
  title: string;
  company: string | null;
  location: string | null;
  sourceUrl: string;
  source: string;
  postingStatus: string;
}

export function formatAlertEmail(searchName: string, jobs: AlertJob[]): { subject: string; text: string } {
  const lines = jobs.slice(0, 50).map((j, i) => {
    const status = POSTING_STATUS_LABEL[j.postingStatus as PostingStatus] ?? j.postingStatus;
    return `${i + 1}. ${j.title}${j.company ? ` — ${j.company}` : ""}${j.location ? ` (${j.location})` : ""}\n   Source: ${j.source} · Status: ${status}\n   ${j.sourceUrl || "(no link — pasted)"}`;
  });
  return {
    subject: `CareerOS: ${jobs.length} new match${jobs.length === 1 ? "" : "es"} for "${searchName}"`,
    text: `New results for your saved search "${searchName}":\n\n${lines.join("\n\n")}\n\nSearch results marked "not a confirmed vacancy" are web snippets; open the link to verify before applying.\nYou receive this because you enabled email alerts for this saved search. Turn them off in CareerOS → Discover.`,
  };
}

/** Send a discovery alert only with explicit opt-in (per search AND global) and configured SMTP. Returns whether it was sent. */
export async function sendDiscoveryAlert(userId: string, search: { name: string; emailAlerts: boolean }, jobs: AlertJob[]): Promise<{ sent: boolean; reason: string | null }> {
  if (!jobs.length) return { sent: false, reason: "No new matches." };
  if (!search.emailAlerts) return { sent: false, reason: "Email alerts are off for this saved search." };
  const avail = emailAlertsAvailable(userId);
  if (!avail.ok) return { sent: false, reason: avail.reason };
  const { subject, text } = formatAlertEmail(search.name, jobs);
  await sendToSelf(userId, subject, text);
  return { sent: true, reason: null };
}
