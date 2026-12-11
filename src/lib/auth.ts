import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, gt } from "drizzle-orm";
import { getDb, schema } from "./db";
import { hashPassword, randomToken, verifyPassword } from "./crypto";
import { newId, nowIso, sha256 } from "./util";
import { AppError, unauthorized } from "./errors";

export const SESSION_COOKIE = "careeros_session";
const SESSION_DAYS = 30;

export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
}

export function userCount(): number {
  return getDb().select({ id: schema.users.id }).from(schema.users).all().length;
}

export function createUser(input: { email: string; displayName: string; password: string }): SessionUser {
  const db = getDb();
  if (input.password.length < 10) throw new AppError("weak_password", "Password must be at least 10 characters", 400);
  const email = input.email.trim().toLowerCase();
  const existing = db.select().from(schema.users).where(eq(schema.users.email, email)).get();
  if (existing) throw new AppError("conflict", "An account with this email already exists", 409);
  const now = nowIso();
  const user = { id: newId(), email, displayName: input.displayName.trim() || email, passwordHash: hashPassword(input.password), createdAt: now, updatedAt: now };
  db.insert(schema.users).values(user).run();
  db.insert(schema.preferences).values({ userId: user.id, updatedAt: now }).run();
  db.insert(schema.profiles).values({ userId: user.id, email, fullName: input.displayName.trim() || null, updatedAt: now }).run();
  return { id: user.id, email: user.email, displayName: user.displayName };
}

export function authenticate(email: string, password: string): SessionUser | null {
  const u = getDb().select().from(schema.users).where(eq(schema.users.email, email.trim().toLowerCase())).get();
  if (!u || !verifyPassword(password, u.passwordHash)) return null;
  return { id: u.id, email: u.email, displayName: u.displayName };
}

/** Create a session row and return the raw token (only the hash is stored). */
export function createSessionToken(userId: string): { token: string; expiresAt: Date } {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
  getDb().insert(schema.sessions).values({ id: sha256(token), userId, expiresAt: expiresAt.toISOString(), createdAt: nowIso() }).run();
  return { token, expiresAt };
}

export async function startSession(userId: string) {
  const { token, expiresAt } = createSessionToken(userId);
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "true" || !!process.env.VERCEL,
    path: "/",
    expires: expiresAt,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) getDb().delete(schema.sessions).where(eq(schema.sessions.id, sha256(token))).run();
  jar.delete(SESSION_COOKIE);
}

export function userForToken(token: string | undefined | null): SessionUser | null {
  if (!token) return null;
  const row = getDb()
    .select({ id: schema.users.id, email: schema.users.email, displayName: schema.users.displayName })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.sessions.userId, schema.users.id))
    .where(and(eq(schema.sessions.id, sha256(token)), gt(schema.sessions.expiresAt, nowIso())))
    .get();
  return row ?? null;
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  return userForToken(jar.get(SESSION_COOKIE)?.value);
}

/** For server components/pages: redirect to login (or first-run setup) when signed out. */
export async function requireUser(): Promise<SessionUser> {
  const u = await getSessionUser();
  if (!u) redirect(userCount() === 0 ? "/setup" : "/login");
  return u;
}

/** For route handlers: throw 401 when signed out. */
export async function requireApiUser(): Promise<SessionUser> {
  const u = await getSessionUser();
  if (!u) throw unauthorized();
  return u;
}
