import "server-only";
import { and, eq, ne } from "drizzle-orm";
import { getDb, schema } from "../db";
import { decrypt } from "../crypto";
import { AppError } from "../errors";
import { getAIProvider } from "../ai/provider";
import { fixtureAIEnabled } from "../ai/fixture-provider";

export interface SearchHit {
  url: string;
  title: string;
  snippet: string | null;
  publishedAt: string | null;
}

export interface SearchProvider {
  id: "tavily" | "brave" | "anthropic_web_search" | "fixture";
  isFixture: boolean;
  search(query: string, maxResults: number): Promise<SearchHit[]>;
}

function tavily(apiKey: string): SearchProvider {
  return {
    id: "tavily",
    isFixture: false,
    async search(query, maxResults) {
      let res: Response;
      try {
        res = await fetch("https://api.tavily.com/search", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ query, max_results: maxResults, search_depth: "basic", include_answer: false }),
          signal: AbortSignal.timeout(30000),
        });
      } catch {
        throw new AppError("provider_unavailable", "Could not reach Tavily search (network error)", 502);
      }
      if (res.status === 401 || res.status === 403) throw new AppError("provider_auth_failed", "Tavily rejected the API key", 502);
      if (!res.ok) throw new AppError("provider_error", `Tavily search failed (${res.status})`, 502);
      const data = (await res.json()) as { results?: { title: string; url: string; content?: string; published_date?: string }[] };
      return (data.results ?? []).map((r) => ({ url: r.url, title: r.title, snippet: r.content ?? null, publishedAt: r.published_date ?? null }));
    },
  };
}

function brave(apiKey: string): SearchProvider {
  return {
    id: "brave",
    isFixture: false,
    async search(query, maxResults) {
      let res: Response;
      try {
        res = await fetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${Math.min(maxResults, 20)}`, {
          headers: { Accept: "application/json", "X-Subscription-Token": apiKey },
          signal: AbortSignal.timeout(30000),
        });
      } catch {
        throw new AppError("provider_unavailable", "Could not reach Brave Search (network error)", 502);
      }
      if (res.status === 401 || res.status === 403) throw new AppError("provider_auth_failed", "Brave Search rejected the API key", 502);
      if (!res.ok) throw new AppError("provider_error", `Brave Search failed (${res.status})`, 502);
      const data = (await res.json()) as { web?: { results?: { title: string; url: string; description?: string; page_age?: string }[] } };
      return (data.web?.results ?? []).map((r) => ({ url: r.url, title: r.title, snippet: r.description ? r.description.replace(/<[^>]+>/g, "") : null, publishedAt: r.page_age ?? null }));
    },
  };
}

/** Deterministic test-only search results (example.org/example.com domains). Never used outside opted-in tests. */
function fixtureSearch(): SearchProvider {
  return {
    id: "fixture",
    isFixture: true,
    async search(query) {
      const slug = query.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
      return [
        { url: `https://example.org/fixture/${slug}/about`, title: `TEST FIXTURE — About (${query})`, snippet: "Fixture snippet: company overview text for automated tests.", publishedAt: "2026-01-15" },
        { url: `https://example.com/fixture/${slug}/news`, title: `TEST FIXTURE — News (${query})`, snippet: "Fixture snippet: recent development used only in tests.", publishedAt: "2026-06-01" },
      ];
    },
  };
}

export function getSearchProvider(userId: string): SearchProvider | null {
  if (fixtureAIEnabled()) return fixtureSearch();
  const conns = getDb()
    .select()
    .from(schema.providerConnections)
    .where(and(eq(schema.providerConnections.userId, userId), eq(schema.providerConnections.kind, "search"), ne(schema.providerConnections.status, "revoked")))
    .all();
  const conn = conns.find((c) => c.config?.active === true) ?? conns.find((c) => c.status === "connected") ?? conns[0];
  if (conn) {
    const key = conn.encryptedSecret ? decrypt(conn.encryptedSecret) : "";
    if (conn.provider === "tavily" && key) return tavily(key);
    if (conn.provider === "brave" && key) return brave(key);
    if (conn.provider === "anthropic_web_search") {
      const ai = getAIProvider(userId);
      if (ai?.webSearch) return { id: "anthropic_web_search", isFixture: false, search: (q, n) => ai.webSearch!(q, n) };
    }
  }
  if (process.env.TAVILY_API_KEY) return tavily(process.env.TAVILY_API_KEY);
  if (process.env.BRAVE_SEARCH_API_KEY) return brave(process.env.BRAVE_SEARCH_API_KEY);
  if (process.env.SEARCH_PROVIDER === "anthropic_web_search") {
    const ai = getAIProvider(userId);
    if (ai?.webSearch) return { id: "anthropic_web_search", isFixture: false, search: (q, n) => ai.webSearch!(q, n) };
  }
  return null;
}
