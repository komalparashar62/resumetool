import { NextRequest } from "next/server";
import { createUser, createSessionToken } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";

let counter = 0;

/** Create a user and return it with a session token (does not change the active cookie). */
export function createTestUser(name = "Test User") {
  counter++;
  const user = createUser({ email: `user${counter}-${Date.now()}@example.test`, displayName: name, password: "correct-horse-battery" });
  const { token } = createSessionToken(user.id);
  return { user, token };
}

/** Make subsequent route calls act as this session token (null = signed out). */
export function actAs(token: string | null) {
  (globalThis as any).__testCookie.token = token;
}

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

/** Invoke a Next.js route handler directly. Returns status and parsed JSON (or text). */
export async function callRoute(handler: Handler, opts: { method?: string; url?: string; body?: unknown; params?: Record<string, string>; form?: FormData } = {}) {
  const url = new URL(opts.url ?? "/api/test", "http://localhost:3000");
  const init: RequestInit = { method: opts.method ?? (opts.body !== undefined || opts.form ? "POST" : "GET") };
  if (opts.form) init.body = opts.form;
  else if (opts.body !== undefined) {
    init.body = JSON.stringify(opts.body);
    init.headers = { "Content-Type": "application/json" };
  }
  const req = new NextRequest(url, init as any);
  const res = await handler(req, { params: Promise.resolve(opts.params ?? {}) });
  const ct = res.headers.get("content-type") ?? "";
  const data = ct.includes("application/json") ? await res.json() : ct.startsWith("text/") ? await res.text() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, data: data as any, headers: res.headers };
}

export function db() {
  return getDb();
}
export { schema };
