import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { newId, nowIso, sha256 } from "../util";
import { AppError, notConfigured } from "../errors";
import { getSearchProvider, type SearchHit } from "./providers";
import { safeFetch } from "./safe-fetch";
import { extractPage } from "./html";

export type { SearchHit } from "./providers";
export { safeFetch, assertPublicUrl, isPrivateAddress } from "./safe-fetch";
export { extractPage, htmlToText } from "./html";
export { getSearchProvider } from "./providers";

const CACHE_HOURS = 24;

/** Refuse to send the user's own identifiers (name, email, phone) to a general web search. */
export function assertNoPersonalIdentifiers(userId: string, query: string) {
  const p = getDb().select().from(schema.profiles).where(eq(schema.profiles.userId, userId)).get();
  const u = getDb().select().from(schema.users).where(eq(schema.users.id, userId)).get();
  const q = query.toLowerCase();
  const ids = [p?.fullName, p?.email, p?.phone, u?.email, u?.displayName].filter((s): s is string => !!s && s.trim().length >= 4).map((s) => s.toLowerCase());
  if (ids.some((id) => q.includes(id))) throw new AppError("pii_in_query", "Search queries must not include your personal identifiers (name, email or phone).", 400);
}

/**
 * Run a web search through the configured permitted provider, with a 24h cache by query.
 * Results are retrieval data: URLs come only from the provider response.
 */
export async function webSearch(userId: string, query: string, opts: { maxResults?: number; refresh?: boolean } = {}): Promise<{ hits: SearchHit[]; provider: string; retrievedAt: string; cached: boolean; isFixture: boolean }> {
  const provider = getSearchProvider(userId);
  if (!provider) throw notConfigured("Search provider", "No web search provider is configured. Add Tavily, Brave or Anthropic web search in Settings → Providers, or paste sources manually.");
  assertNoPersonalIdentifiers(userId, query);
  const db = getDb();
  const qh = sha256(`${provider.id}:${query.trim().toLowerCase()}:${opts.maxResults ?? 8}`);
  if (!opts.refresh) {
    const cached = db
      .select()
      .from(schema.searchCache)
      .where(and(eq(schema.searchCache.userId, userId), eq(schema.searchCache.provider, provider.id), eq(schema.searchCache.queryHash, qh)))
      .orderBy(desc(schema.searchCache.retrievedAt))
      .get();
    if (cached && Date.now() - Date.parse(cached.retrievedAt) < CACHE_HOURS * 3600_000) {
      return { hits: cached.results as SearchHit[], provider: provider.id, retrievedAt: cached.retrievedAt, cached: true, isFixture: provider.isFixture };
    }
  }
  const hits = (await provider.search(query, opts.maxResults ?? 8)).filter((h) => /^https?:\/\//.test(h.url));
  const retrievedAt = nowIso();
  db.insert(schema.searchCache).values({ id: newId(), userId, provider: provider.id, queryHash: qh, query, results: hits, retrievedAt }).run();
  return { hits, provider: provider.id, retrievedAt, cached: false, isFixture: provider.isFixture };
}

export interface SourceInput {
  url?: string | null;
  title?: string | null;
  publisher?: string | null;
  publishedAt?: string | null;
  retrievedAt?: string;
  origin: "search" | "fetch" | "user" | "api";
  snippet?: string | null;
  contentExcerpt?: string | null;
  isFixture?: boolean;
}

/** Persist a source record and return its id. */
export function recordSource(userId: string, s: SourceInput): string {
  const id = newId();
  const excerpt = s.contentExcerpt ? s.contentExcerpt.slice(0, 20000) : null;
  getDb()
    .insert(schema.sources)
    .values({
      id,
      userId,
      url: s.url ?? null,
      title: s.title ?? null,
      publisher: s.publisher ?? (s.url ? safeHost(s.url) : null),
      publishedAt: s.publishedAt ?? null,
      retrievedAt: s.retrievedAt ?? nowIso(),
      origin: s.origin,
      snippet: s.snippet ?? null,
      contentExcerpt: excerpt,
      contentHash: excerpt ? sha256(excerpt) : null,
      isFixture: s.isFixture ?? false,
      createdAt: nowIso(),
    })
    .run();
  return id;
}

function safeHost(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** Fetch a public page safely and return readable text (for research or job intake). */
export async function fetchReadable(url: string, opts: { maxChars?: number } = {}) {
  const r = await safeFetch(url);
  if (r.status === 401 || r.status === 403) throw new AppError("fetch_blocked", "The page requires sign-in or blocks automated access. Paste the text instead.", 422);
  if (r.status === 404 || r.status === 410) throw new AppError("fetch_not_found", "The page was not found (it may have expired).", 422);
  if (r.status >= 400) throw new AppError("fetch_failed", `The page returned HTTP ${r.status}. Paste the text instead.`, 422);
  const ct = r.contentType.toLowerCase();
  if (ct.includes("application/pdf")) throw new AppError("fetch_unsupported", "PDF pages cannot be imported from a URL; download and paste the text.", 422);
  const page = ct.includes("html") || r.text.trimStart().startsWith("<") ? extractPage(r.text) : { title: null, text: r.text, publishedAt: null, siteName: null, jobPosting: null, loginWall: false };
  return { ...page, text: page.text.slice(0, opts.maxChars ?? 60000), finalUrl: r.finalUrl, status: r.status };
}
