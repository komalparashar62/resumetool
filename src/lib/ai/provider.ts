import "server-only";
import { and, eq, ne } from "drizzle-orm";
import { getDb, schema } from "../db";
import { decrypt } from "../crypto";
import type { AIProvider } from "./types";
import { createAnthropicProvider, DEFAULT_ANTHROPIC_MODEL } from "./anthropic";
import { createOpenAIProvider, DEFAULT_GROQ_MODEL, DEFAULT_GROQ_TPM, DEFAULT_OPENAI_MODEL } from "./openai";
import { createFixtureProvider, fixtureAIEnabled } from "./fixture-provider";

export interface AIStatus {
  configured: boolean;
  provider: "anthropic" | "openai" | "groq" | "fixture" | null;
  model: string | null;
  source: "settings" | "env" | "fixture" | null;
  isFixture: boolean;
}

interface Resolved {
  provider: AIProvider;
  source: AIStatus["source"];
}

function resolve(userId: string): Resolved | null {
  if (fixtureAIEnabled()) return { provider: createFixtureProvider(), source: "fixture" };
  const db = getDb();
  const conns = db
    .select()
    .from(schema.providerConnections)
    .where(and(eq(schema.providerConnections.userId, userId), eq(schema.providerConnections.kind, "ai"), ne(schema.providerConnections.status, "revoked")))
    .all();
  // Prefer the connection marked active, then any connected one.
  const conn = conns.find((c) => c.config?.active === true) ?? conns.find((c) => c.status === "connected") ?? conns[0];
  if (conn) {
    const key = conn.encryptedSecret ? decrypt(conn.encryptedSecret) : undefined;
    const model = (conn.config?.model as string) || undefined;
    if (conn.provider === "anthropic") return { provider: createAnthropicProvider({ apiKey: key, model, useFallbacks: conn.config?.useFallbacks !== false }), source: "settings" };
    if (conn.provider === "openai" && key) return { provider: createOpenAIProvider({ apiKey: key, model, baseUrl: conn.config?.baseUrl as string }), source: "settings" };
    if (conn.provider === "groq" && key) return { provider: createGroqProvider(key, model), source: "settings" };
  }
  const envProvider = (process.env.AI_PROVIDER || "").toLowerCase();
  if ((envProvider === "anthropic" || !envProvider) && (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_USE_DEFAULT_CREDENTIALS === "1")) {
    return { provider: createAnthropicProvider({ apiKey: process.env.ANTHROPIC_API_KEY || undefined, model: process.env.ANTHROPIC_MODEL || DEFAULT_ANTHROPIC_MODEL }), source: "env" };
  }
  if ((envProvider === "openai" || !envProvider) && process.env.OPENAI_API_KEY) {
    return { provider: createOpenAIProvider({ apiKey: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL || DEFAULT_OPENAI_MODEL, baseUrl: process.env.OPENAI_BASE_URL || undefined }), source: "env" };
  }
  if ((envProvider === "groq" || !envProvider) && process.env.GROQ_API_KEY) {
    return { provider: createGroqProvider(process.env.GROQ_API_KEY, process.env.GROQ_MODEL), source: "env" };
  }
  return null;
}

/** Groq: OpenAI-compatible API. Requests are sized to fit its tokens-per-minute limit (free tier: 8,000). */
function createGroqProvider(apiKey: string, model?: string): AIProvider {
  const tpm = Number(process.env.GROQ_TPM_LIMIT) || DEFAULT_GROQ_TPM;
  return createOpenAIProvider({ apiKey, model: model || DEFAULT_GROQ_MODEL, id: "groq", label: "Groq", requestTokenBudget: tpm, reasoningEffort: true });
}

export function getAIProvider(userId: string): AIProvider | null {
  return resolve(userId)?.provider ?? null;
}

export function getAIStatus(userId: string): AIStatus {
  const r = resolve(userId);
  if (!r) return { configured: false, provider: null, model: null, source: null, isFixture: false };
  return { configured: true, provider: r.provider.id, model: r.provider.model, source: r.source, isFixture: r.provider.isFixture };
}
