import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "../../db";
import { decrypt, encrypt, maskSecret } from "../../crypto";
import { newId, nowIso } from "../../util";

export type ConnectionRow = typeof schema.providerConnections.$inferSelect;

export function getConnection(userId: string, provider: string): ConnectionRow | null {
  return (
    getDb()
      .select()
      .from(schema.providerConnections)
      .where(and(eq(schema.providerConnections.userId, userId), eq(schema.providerConnections.provider, provider)))
      .get() ?? null
  );
}

/** Insert or update the user's connection for a provider. `secret` (plain) is encrypted; pass null to clear, undefined to keep. */
export function upsertConnection(
  userId: string,
  input: { kind: string; provider: string; config?: Record<string, unknown>; secret?: string | null; status?: string; scopes?: string[]; consentAt?: string | null; lastTestedAt?: string | null; lastError?: string | null },
): ConnectionRow {
  const db = getDb();
  const now = nowIso();
  const existing = getConnection(userId, input.provider);
  const patch: Partial<typeof schema.providerConnections.$inferInsert> = { updatedAt: now };
  if (input.config !== undefined) patch.config = input.config;
  if (input.secret !== undefined) patch.encryptedSecret = input.secret === null ? null : encrypt(input.secret);
  if (input.status !== undefined) patch.status = input.status;
  if (input.scopes !== undefined) patch.scopes = input.scopes;
  if (input.consentAt !== undefined) patch.consentAt = input.consentAt;
  if (input.lastTestedAt !== undefined) patch.lastTestedAt = input.lastTestedAt;
  if (input.lastError !== undefined) patch.lastError = input.lastError;
  if (existing) {
    db.update(schema.providerConnections).set(patch).where(eq(schema.providerConnections.id, existing.id)).run();
  } else {
    db.insert(schema.providerConnections)
      .values({ id: newId(), userId, kind: input.kind, provider: input.provider, status: input.status ?? "untested", config: input.config ?? {}, scopes: input.scopes ?? [], encryptedSecret: patch.encryptedSecret ?? null, consentAt: input.consentAt ?? null, lastTestedAt: input.lastTestedAt ?? null, lastError: input.lastError ?? null, createdAt: now, updatedAt: now })
      .run();
  }
  return getConnection(userId, input.provider)!;
}

export function deleteConnection(userId: string, provider: string) {
  getDb()
    .delete(schema.providerConnections)
    .where(and(eq(schema.providerConnections.userId, userId), eq(schema.providerConnections.provider, provider)))
    .run();
}

export function readSecret(row: ConnectionRow | null): string | null {
  if (!row?.encryptedSecret) return null;
  try {
    return decrypt(row.encryptedSecret);
  } catch {
    return null;
  }
}

// ── Adzuna ───────────────────────────────────────────────────────────────

export function getAdzunaCredentials(userId: string): { appId: string; appKey: string; origin: "settings" | "env" } | null {
  const row = getConnection(userId, "adzuna");
  const appId = typeof row?.config?.appId === "string" ? (row.config.appId as string) : "";
  const appKey = readSecret(row);
  if (row && row.status !== "revoked" && appId && appKey) return { appId, appKey, origin: "settings" };
  if (process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY) return { appId: process.env.ADZUNA_APP_ID, appKey: process.env.ADZUNA_APP_KEY, origin: "env" };
  return null;
}

export function adzunaStatus(userId: string) {
  const row = getConnection(userId, "adzuna");
  const creds = getAdzunaCredentials(userId);
  return {
    configured: !!creds,
    origin: creds?.origin ?? null,
    appId: typeof row?.config?.appId === "string" ? (row.config.appId as string) : creds?.origin === "env" ? process.env.ADZUNA_APP_ID ?? null : null,
    keyMasked: creds ? maskSecret(creds.appKey) : null,
    status: row?.status ?? (creds?.origin === "env" ? "env" : "not_configured"),
    lastTestedAt: row?.lastTestedAt ?? null,
    lastError: row?.lastError ?? null,
  };
}

// ── SMTP ─────────────────────────────────────────────────────────────────

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  from: string;
  alertTo: string | null;
  password: string;
}

export function getSmtpConfig(userId: string): SmtpConfig | null {
  const row = getConnection(userId, "smtp");
  if (!row || row.status === "revoked") return null;
  const c = row.config ?? {};
  const password = readSecret(row);
  if (typeof c.host !== "string" || !c.host || typeof c.from !== "string" || !c.from) return null;
  return {
    host: c.host,
    port: typeof c.port === "number" ? c.port : 587,
    secure: c.secure === true,
    user: typeof c.user === "string" ? c.user : "",
    from: c.from,
    alertTo: typeof c.alertTo === "string" && c.alertTo ? c.alertTo : null,
    password: password ?? "",
  };
}

export function smtpStatus(userId: string) {
  const row = getConnection(userId, "smtp");
  const cfg = getSmtpConfig(userId);
  return {
    configured: !!cfg,
    status: row?.status ?? "not_configured",
    host: cfg?.host ?? null,
    port: cfg?.port ?? null,
    secure: cfg?.secure ?? false,
    user: cfg?.user ?? null,
    from: cfg?.from ?? null,
    alertTo: cfg?.alertTo ?? null,
    passwordSet: !!cfg?.password,
    lastTestedAt: row?.lastTestedAt ?? null,
    lastError: row?.lastError ?? null,
  };
}
