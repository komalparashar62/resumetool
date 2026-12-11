/**
 * Pure helpers for classifying and prioritising research sources (no DB, unit-testable).
 * Classification is a heuristic based on the URL host only; it never upgrades unverifiable content.
 */

export type SourceKind = "official" | "regulator" | "news" | "review" | "forum" | "user" | "other";

const REVIEW_HOSTS = ["glassdoor.", "indeed.com", "ambitionbox.", "kununu.", "comparably.", "teamblind.", "levels.fyi", "payscale.", "trustpilot.", "g2.com", "capterra.", "jobcase.", "fishbowlapp."];
const FORUM_HOSTS = ["reddit.com", "quora.com", "news.ycombinator.com", "stackexchange.com", "stackoverflow.com", "medium.com", "substack.com", "twitter.com", "x.com", "facebook.com", "tiktok.com", "youtube.com", "discord."];
const REGULATOR_SUFFIXES = ["gov", "gov.uk", "gc.ca", "canada.ca", "europa.eu", "bund.de", "gouv.fr", "gov.in", "nic.in", "gov.sg", "gov.au", "gov.ae", "overheid.nl", "rijksoverheid.nl", "ind.nl", "service.gov.uk", "oecd.org", "who.int", "imf.org", "worldbank.org", "mom.gov.sg", "homeaffairs.gov.au", "uscis.gov", "sec.gov"];
const REGULATOR_PATTERNS = [/(^|\.)gov\.[a-z]{2}$/, /(^|\.)gob\.[a-z]{2}$/, /(^|\.)go\.[a-z]{2}$/, ...REGULATOR_SUFFIXES.map((x) => new RegExp(`(^|\\.)${x.replace(/\./g, "\\.")}$`))];
const NEWS_HOSTS = ["reuters.com", "bloomberg.com", "ft.com", "wsj.com", "nytimes.com", "theguardian.com", "bbc.co.uk", "bbc.com", "techcrunch.com", "economist.com", "cnbc.com", "forbes.com", "businessinsider.com", "theverge.com", "economictimes.indiatimes.com", "livemint.com", "handelsblatt.com", "straitstimes.com", "afr.com", "theglobeandmail.com", "apnews.com"];

export function hostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** Normalise a user-entered domain ("https://www.Acme.com/about" → "acme.com"). Returns null if not a plausible domain. */
export function normalizeDomain(input: string | null | undefined): string | null {
  if (!input) return null;
  const raw = input.trim().toLowerCase();
  if (!raw) return null;
  const host = hostOf(/^https?:\/\//.test(raw) ? raw : `https://${raw}`);
  if (!host || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) return null;
  return host;
}

function hostMatches(host: string, list: string[]) {
  return list.some((h) => (h.endsWith(".") ? host.includes(h) : host === h || host.endsWith("." + h)));
}

/** Classify a source by its URL (and origin). User-pasted text without URL is "user". */
export function classifySource(url: string | null | undefined, opts: { companyDomain?: string | null; origin?: string | null } = {}): SourceKind {
  const host = hostOf(url);
  if (!host) return opts.origin === "user" ? "user" : "other";
  const domain = opts.companyDomain ? normalizeDomain(opts.companyDomain) : null;
  if (domain && (host === domain || host.endsWith("." + domain))) return "official";
  if (hostMatches(host, REVIEW_HOSTS)) return "review";
  if (hostMatches(host, FORUM_HOSTS)) return "forum";
  if (REGULATOR_PATTERNS.some((r) => r.test(host))) return "regulator";
  if (hostMatches(host, NEWS_HOSTS)) return "news";
  return opts.origin === "user" ? "user" : "other";
}

export const SOURCE_KIND_LABEL: Record<SourceKind, string> = {
  official: "Official company source",
  regulator: "Official / regulator source",
  news: "Reputable news",
  review: "Review site (opinions)",
  forum: "Forum / social (opinions)",
  user: "Pasted by you",
  other: "Other web source",
};

const PRIORITY: Record<SourceKind, number> = { official: 0, regulator: 1, news: 2, user: 3, other: 4, review: 5, forum: 6 };

/** True for review sites and forums: their content is opinion, never verified company policy. */
export function isOpinionKind(kind: SourceKind) {
  return kind === "review" || kind === "forum";
}

/** Order search hits: official domain, regulators, reputable news, others, then review sites/forums. Dedupe by URL. */
export function prioritiseHits<T extends { url: string }>(hits: T[], companyDomain?: string | null): T[] {
  const seen = new Set<string>();
  const unique = hits.filter((h) => {
    const k = h.url.replace(/[#?].*$/, "").replace(/\/+$/, "").toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return unique
    .map((h, i) => ({ h, i, p: PRIORITY[classifySource(h.url, { companyDomain })] }))
    .sort((a, b) => a.p - b.p || a.i - b.i)
    .map((x) => x.h);
}

/** Parse a loosely formatted date into an ISO date (YYYY-MM-DD) or null. */
export function toIsoDate(s: string | null | undefined): string | null {
  if (!s) return null;
  const t = Date.parse(s);
  if (isNaN(t)) return null;
  return new Date(t).toISOString().slice(0, 10);
}

export const STALE_MONTHS = 18;

/** True if the date is older than `months` months relative to `now`. Unknown dates are not stale (they are "date unknown"). */
export function isOlderThanMonths(date: string | null | undefined, now: Date, months = STALE_MONTHS): boolean {
  const iso = toIsoDate(date);
  if (!iso) return false;
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
  return Date.parse(iso) < cutoff.getTime();
}
