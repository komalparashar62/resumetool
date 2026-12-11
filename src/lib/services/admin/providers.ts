import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "../../db";
import { decrypt, encrypt, maskSecret } from "../../crypto";
import { newId, nowIso } from "../../util";
import { badRequest, notFound } from "../../errors";
import { audit } from "../../audit";
import { getAIProvider, getAIStatus } from "../../ai/provider";
import { getSearchProvider } from "../../search/providers";
import { fixtureAIEnabled } from "../../ai/fixture-provider";

/** Providers configurable from Settings → Providers. Secrets are stored encrypted and never returned. */
export const PROVIDER_CATALOG = {
  anthropic: { kind: "ai", label: "Anthropic (Claude)", needsKey: true, defaultModel: "claude-opus-5-5", models: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"], docs: "https://platform.claude.com/" },
  openai: { kind: "ai", label: "OpenAI", needsKey: true, defaultModel: "gpt-5", models: [], docs: "https://platform.openai.com/" },
  groq: { kind: "ai", label: "Groq (free tier available)", needsKey: true, defaultModel: "openai/gpt-oss-120b", models: ["openai/gpt-oss-120b", "openai/gpt-oss-20b"], docs: "https://console.groq.com/keys" },
  tavily: { kind: "search", label: "Tavily web search", needsKey: true, docs: "https://tavily.com/" },
  brave: { kind: "search", label: "Brave Search API", needsKey: true, docs: "https://brave.com/search/api/" },
  anthropic_web_search: { kind: "search", label: "Anthropic web search tool (uses your Anthropic key)", needsKey: false, docs: "https://platform.claude.com/" },
} as const;
export type CatalogProvider = keyof typeof PROVIDER_CATALOG;

export function listConnections(userId: string) {
  const rows = getDb().select().from(schema.providerConnections).where(eq(schema.providerConnections.userId, userId)).all();
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    provider: r.provider,
    status: r.status,
    config: r.config,
    scopes: r.scopes,
    keyHint: r.encryptedSecret ? maskSecret(safeDecrypt(r.encryptedSecret)) : null,
    consentAt: r.consentAt,
    lastTestedAt: r.lastTestedAt,
    lastError: r.lastError,
    updatedAt: r.updatedAt,
  }));
}

function safeDecrypt(s: string) {
  try {
    return decrypt(s);
  } catch {
    return null;
  }
}

export function envProviders() {
  return {
    anthropic: !!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_USE_DEFAULT_CREDENTIALS === "1",
    openai: !!process.env.OPENAI_API_KEY,
    groq: !!process.env.GROQ_API_KEY,
    tavily: !!process.env.TAVILY_API_KEY,
    brave: !!process.env.BRAVE_SEARCH_API_KEY,
    adzuna: !!(process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY),
    google: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
  };
}

export function providerStatus(userId: string) {
  const search = getSearchProvider(userId);
  return {
    ai: getAIStatus(userId),
    search: { configured: !!search, provider: search?.id ?? null, isFixture: search?.isFixture ?? false },
    fixtureMode: fixtureAIEnabled(),
    env: envProviders(),
  };
}

/** Save (or replace) a provider connection. Requires explicit consent to send data to the provider. */
export function saveConnection(userId: string, input: { provider: CatalogProvider; apiKey?: string | null; model?: string | null; baseUrl?: string | null; active?: boolean; useFallbacks?: boolean; consent: boolean }) {
  const cat = PROVIDER_CATALOG[input.provider];
  if (!cat) throw badRequest("Unknown provider");
  if (!input.consent) throw badRequest("Consent is required: confirm that you allow CareerOS to send the minimum necessary data to this provider.");
  const db = getDb();
  const existing = db.select().from(schema.providerConnections).where(and(eq(schema.providerConnections.userId, userId), eq(schema.providerConnections.provider, input.provider))).get();
  const key = input.apiKey?.trim();
  if (cat.needsKey && !key && !existing?.encryptedSecret) throw badRequest("An API key is required for this provider");
  const config: Record<string, unknown> = { ...(existing?.config ?? {}) };
  if ("defaultModel" in cat) config.model = input.model?.trim() || (config.model as string) || cat.defaultModel;
  if (input.baseUrl !== undefined) config.baseUrl = input.baseUrl || null;
  if (input.useFallbacks !== undefined) config.useFallbacks = input.useFallbacks;
  config.active = input.active ?? true;
  const now = nowIso();
  if (config.active) {
    // Only one active provider per kind.
    for (const other of db.select().from(schema.providerConnections).where(and(eq(schema.providerConnections.userId, userId), eq(schema.providerConnections.kind, cat.kind))).all()) {
      if (other.provider !== input.provider && other.config?.active) db.update(schema.providerConnections).set({ config: { ...other.config, active: false }, updatedAt: now }).where(eq(schema.providerConnections.id, other.id)).run();
    }
  }
  const values = {
    kind: cat.kind,
    provider: input.provider,
    status: "untested" as const,
    encryptedSecret: key ? encrypt(key) : (existing?.encryptedSecret ?? null),
    config,
    consentAt: now,
    lastError: null,
    updatedAt: now,
  };
  if (existing) db.update(schema.providerConnections).set(values).where(eq(schema.providerConnections.id, existing.id)).run();
  else db.insert(schema.providerConnections).values({ id: newId(), userId, ...values, scopes: [], createdAt: now }).run();
  audit(userId, "provider.saved", "provider", input.provider, { kind: cat.kind });
  return listConnections(userId).find((c) => c.provider === input.provider)!;
}

/** Revoke: delete the stored secret and mark revoked. The provider is no longer used. */
export function revokeConnection(userId: string, provider: string) {
  const db = getDb();
  const row = db.select().from(schema.providerConnections).where(and(eq(schema.providerConnections.userId, userId), eq(schema.providerConnections.provider, provider))).get();
  if (!row) throw notFound("Provider connection");
  db.update(schema.providerConnections)
    .set({ status: "revoked", encryptedSecret: null, config: { ...row.config, active: false }, updatedAt: nowIso() })
    .where(eq(schema.providerConnections.id, row.id))
    .run();
  audit(userId, "provider.revoked", "provider", provider, {});
}

/** Live connection test. Uses a neutral query with no personal data. */
export async function testConnection(userId: string, provider: string) {
  const db = getDb();
  const row = db.select().from(schema.providerConnections).where(and(eq(schema.providerConnections.userId, userId), eq(schema.providerConnections.provider, provider))).get();
  if (!row || row.status === "revoked") throw notFound("Provider connection");
  let ok = false;
  let message = "";
  if (row.kind === "ai") {
    // Temporarily ensure this provider is the one resolved.
    const ai = getAIProvider(userId);
    if (!ai || ai.id !== provider) {
      message = "This provider is saved but not active. Mark it active to test it.";
    } else {
      const r = await ai.test();
      ok = r.ok;
      message = r.message;
    }
  } else if (row.kind === "search") {
    const sp = getSearchProvider(userId);
    if (!sp || sp.id !== provider) message = "This provider is saved but not active. Mark it active to test it.";
    else {
      try {
        const hits = await sp.search("product management best practices", 3);
        ok = true;
        message = `Search returned ${hits.length} result(s).`;
      } catch (e) {
        message = e instanceof Error ? e.message : String(e);
      }
    }
  }
  db.update(schema.providerConnections)
    .set({ status: ok ? "connected" : "error", lastTestedAt: nowIso(), lastError: ok ? null : message, updatedAt: nowIso() })
    .where(eq(schema.providerConnections.id, row.id))
    .run();
  return { ok, message };
}
