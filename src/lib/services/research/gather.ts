import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { fetchReadable, getSearchProvider, recordSource, webSearch, type SearchHit } from "@/lib/search";
import { AppError } from "@/lib/errors";
import { nowIso, truncate } from "@/lib/util";
import { classifySource, hostOf, prioritiseHits, toIsoDate, type SourceKind } from "@/lib/research/sources";
import type { PromptSource } from "@/lib/research/prompt";

export interface PastedSource {
  url?: string | null;
  title?: string | null;
  text: string;
}

export interface GatheredSource {
  id: string;
  alias: string;
  url: string | null;
  title: string | null;
  publisher: string | null;
  publishedAt: string | null;
  retrievedAt: string;
  origin: string;
  kind: SourceKind;
  text: string | null;
  isFixture: boolean;
}

export interface GatherResult {
  sources: GatheredSource[];
  searchConfigured: boolean;
  searchError: string | null;
  queryErrors: string[];
  isFixture: boolean;
}

export const SEARCH_NOT_CONFIGURED = "Web search is not configured. Add a search provider in Settings → Providers, or paste sources and notes to research manually.";

function validUrl(u: string | null | undefined): string | null {
  if (!u?.trim()) return null;
  try {
    const p = new URL(u.trim());
    return p.protocol === "http:" || p.protocol === "https:" ? p.toString() : null;
  } catch {
    return null;
  }
}

/** Fetch is skipped for the deterministic test-fixture search provider unless a test explicitly opts in. */
function shouldFetch(isFixture: boolean) {
  return !isFixture || process.env.CAREEROS_FIXTURE_FETCH === "1";
}

/**
 * Collect sources: user-pasted text first (origin "user"), then web search (name/domain queries only),
 * prioritised (official → regulator → news → other → reviews/forums), with safe fetches of the top pages.
 * Never throws for provider problems: they are reported in searchError / queryErrors.
 */
export async function gatherSources(
  userId: string,
  opts: { queries: string[]; pasted?: PastedSource[]; notes?: string | null; companyDomain?: string | null; maxPerQuery?: number; maxSources?: number; fetchTop?: number; refresh?: boolean; skipSearchReason?: string | null },
): Promise<GatherResult> {
  const now = nowIso();
  const out: GatheredSource[] = [];
  const push = (s: Omit<GatheredSource, "alias">) => out.push({ ...s, alias: `S${out.length + 1}` });

  for (const p of opts.pasted ?? []) {
    const text = p.text?.trim();
    if (!text) continue;
    const url = validUrl(p.url);
    const title = p.title?.trim() || (url ? hostOf(url) : null) || "Pasted source";
    const id = recordSource(userId, { url, title, origin: "user", snippet: truncate(text, 300), contentExcerpt: text, retrievedAt: now });
    push({ id, url, title, publisher: url ? hostOf(url) : null, publishedAt: null, retrievedAt: now, origin: "user", kind: classifySource(url, { companyDomain: opts.companyDomain, origin: "user" }), text, isFixture: false });
  }
  if (opts.notes?.trim()) {
    const text = opts.notes.trim();
    const id = recordSource(userId, { url: null, title: "Your research notes", origin: "user", snippet: truncate(text, 300), contentExcerpt: text, retrievedAt: now });
    push({ id, url: null, title: "Your research notes", publisher: null, publishedAt: null, retrievedAt: now, origin: "user", kind: "user", text, isFixture: false });
  }

  const provider = getSearchProvider(userId);
  if (opts.skipSearchReason) return { sources: out, searchConfigured: !!provider, searchError: opts.skipSearchReason, queryErrors: [], isFixture: false };
  if (!provider) return { sources: out, searchConfigured: false, searchError: SEARCH_NOT_CONFIGURED, queryErrors: [], isFixture: false };

  const results = await Promise.allSettled(opts.queries.map((q) => webSearch(userId, q, { maxResults: opts.maxPerQuery ?? 4, refresh: opts.refresh })));
  const hits: (SearchHit & { retrievedAt: string })[] = [];
  const queryErrors: string[] = [];
  let isFixture = provider.isFixture;
  for (const r of results) {
    if (r.status === "fulfilled") {
      isFixture = r.value.isFixture;
      hits.push(...r.value.hits.map((h) => ({ ...h, retrievedAt: r.value.retrievedAt })));
    } else {
      const e = r.reason;
      queryErrors.push(e instanceof AppError ? e.message : e instanceof Error ? e.message : String(e));
    }
  }
  let searchError: string | null = null;
  if (results.length && queryErrors.length === results.length) {
    searchError = `Search provider unavailable: ${queryErrors[0]}. Previous research is kept; paste sources or retry later.`;
  }

  const ordered = prioritiseHits(hits, opts.companyDomain).slice(0, opts.maxSources ?? 12);
  const fetchTop = shouldFetch(isFixture) ? (opts.fetchTop ?? 5) : 0;
  const pages = await Promise.allSettled(ordered.slice(0, fetchTop).map((h) => fetchReadable(h.url, { maxChars: 12000 })));
  ordered.forEach((h, i) => {
    const page = i < pages.length && pages[i].status === "fulfilled" ? (pages[i] as PromiseFulfilledResult<Awaited<ReturnType<typeof fetchReadable>>>).value : null;
    const usable = page && !page.loginWall && page.text.trim().length > 40 ? page : null;
    const url = h.url;
    const publishedAt = toIsoDate(usable?.publishedAt ?? null) ?? toIsoDate(h.publishedAt);
    const retrievedAt = usable ? nowIso() : h.retrievedAt;
    const title = (usable?.title || h.title || hostOf(url)) ?? null;
    const text = usable ? usable.text : h.snippet;
    const id = recordSource(userId, {
      url,
      title,
      publisher: usable?.siteName ?? hostOf(url),
      publishedAt,
      retrievedAt,
      origin: usable ? "fetch" : "search",
      snippet: h.snippet ? truncate(h.snippet, 500) : null,
      contentExcerpt: text,
      isFixture,
    });
    push({ id, url, title, publisher: usable?.siteName ?? hostOf(url), publishedAt, retrievedAt, origin: usable ? "fetch" : "search", kind: classifySource(url, { companyDomain: opts.companyDomain }), text, isFixture });
  });
  return { sources: out, searchConfigured: true, searchError, queryErrors, isFixture };
}

export function toPromptSources(s: GatheredSource[]): PromptSource[] {
  return s.map((x) => ({ alias: x.alias, title: x.title, url: x.url, publisher: x.publisher, publishedAt: x.publishedAt, retrievedAt: x.retrievedAt, kind: x.kind, text: x.text }));
}

/** Load stored sources (scoped to the user) and re-alias them S1.. in the given order. */
export function loadSourcesAsGathered(userId: string, ids: string[], companyDomain?: string | null): GatheredSource[] {
  if (!ids.length) return [];
  const rows = getDb()
    .select()
    .from(schema.sources)
    .where(and(eq(schema.sources.userId, userId), inArray(schema.sources.id, ids)))
    .all();
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids
    .map((id) => byId.get(id))
    .filter((r): r is NonNullable<typeof r> => !!r)
    .map((r, i) => ({
      id: r.id,
      alias: `S${i + 1}`,
      url: r.url,
      title: r.title,
      publisher: r.publisher,
      publishedAt: r.publishedAt,
      retrievedAt: r.retrievedAt,
      origin: r.origin,
      kind: classifySource(r.url, { companyDomain, origin: r.origin }),
      text: r.contentExcerpt ?? r.snippet,
      isFixture: r.isFixture,
    }));
}

/** Public view of source rows for the UI (no content excerpt beyond a short snippet). */
export function sourceCards(userId: string, ids: string[], companyDomain?: string | null) {
  if (!ids.length) return [];
  const rows = getDb()
    .select()
    .from(schema.sources)
    .where(and(eq(schema.sources.userId, userId), inArray(schema.sources.id, ids)))
    .all();
  return rows.map((r) => ({
    id: r.id,
    url: r.url,
    title: r.title,
    publisher: r.publisher,
    publishedAt: r.publishedAt,
    retrievedAt: r.retrievedAt,
    origin: r.origin,
    snippet: r.snippet,
    isFixture: r.isFixture,
    kind: classifySource(r.url, { companyDomain, origin: r.origin }),
  }));
}
