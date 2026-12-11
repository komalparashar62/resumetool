import { vi, beforeAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Each test file gets its own temporary data directory and database.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "careeros-test-"));
process.env.CAREEROS_DATA_DIR = dir;
process.env.DATABASE_PATH = path.join(dir, "test.db");
process.env.CAREEROS_FIXTURE_AI = process.env.CAREEROS_FIXTURE_AI ?? "1";
(process.env as Record<string, string>).NODE_ENV = "test";
delete process.env.ANTHROPIC_API_KEY;
delete process.env.OPENAI_API_KEY;
delete process.env.TAVILY_API_KEY;
delete process.env.BRAVE_SEARCH_API_KEY;

// Session cookie used by next/headers cookies() inside route handlers during tests.
export const testCookie: { token: string | null } = (globalThis as any).__testCookie ?? ((globalThis as any).__testCookie = { token: null });

vi.mock("next/headers", () => {
  const jar = () => ({
    get: (name: string) => (name === "careeros_session" && (globalThis as any).__testCookie?.token ? { name, value: (globalThis as any).__testCookie.token } : undefined),
    set: (name: string, value: string) => {
      if (name === "careeros_session") (globalThis as any).__testCookie.token = value;
    },
    delete: (name: string) => {
      if (name === "careeros_session") (globalThis as any).__testCookie.token = null;
    },
  });
  return { cookies: async () => jar(), headers: async () => new Headers() };
});

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

beforeAll(() => {});
