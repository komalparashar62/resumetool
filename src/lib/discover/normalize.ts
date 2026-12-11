/**
 * Pure discovery helpers: adapter response normalisation, attribute detection, dedup keys and filters.
 * No DB or network access here so everything is unit-testable and reproducible.
 */
import { htmlToText } from "../search/html";
import { canonicalizeUrl, contentHash, normalizeName, sha256 } from "../util";
import { normalizeTerm } from "../scoring/keywords";
import { ADZUNA_COUNTRIES, type DiscoveryFilters, type NormalizedJob, type RemoteType, type Seniority, type Sponsorship } from "./types";

// ── Attribute detection ──────────────────────────────────────────────────

/** Detect remote/hybrid from explicit fields or text. Absence of a signal is "unknown", never "onsite". */
export function detectRemoteType(...texts: (string | null | undefined)[]): RemoteType {
  const t = texts.filter(Boolean).join(" ").toLowerCase();
  if (!t) return "unknown";
  if (/\bhybrid\b/.test(t)) return "hybrid";
  if (/\b(fully remote|remote[- ]first|remote)\b/.test(t) && !/\bnot remote\b|\bno remote\b/.test(t)) return "remote";
  if (/\b(on[- ]?site|in[- ]office|office[- ]based)\b/.test(t)) return "onsite";
  return "unknown";
}

export function workplaceTypeToRemote(v: string | null | undefined): RemoteType {
  const s = (v ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (s === "remote") return "remote";
  if (s === "hybrid") return "hybrid";
  if (s === "onsite" || s === "inoffice") return "onsite";
  return "unknown";
}

/** Infer seniority from a job title. Returns null when the title gives no signal. */
export function detectSeniority(title: string): Seniority | null {
  const t = ` ${title.toLowerCase()} `;
  if (/\b(intern|internship|trainee|apprentice)\b/.test(t)) return "intern";
  if (/\b(chief|cto|ceo|cfo|coo|cpo|vp|vice president)\b/.test(t)) return "executive";
  if (/\b(director|head of)\b/.test(t)) return "director";
  if (/\bprincipal\b/.test(t)) return "principal";
  if (/\b(lead|staff)\b/.test(t)) return "lead";
  if (/\b(senior|sr\.?)\s/.test(t)) return "senior";
  if (/\b(junior|jr\.?|graduate|entry[- ]level|associate)\s/.test(t)) return "junior";
  if (/\b(mid[- ]level|intermediate)\b/.test(t)) return "mid";
  return null;
}

/**
 * Detect visa sponsorship statements. "no" requires an explicit negative statement; silence is "unknown"
 * (unknown is never treated as no).
 */
export function detectSponsorship(text: string | null | undefined): Sponsorship {
  const t = (text ?? "").toLowerCase().replace(/\s+/g, " ");
  if (!t) return "unknown";
  const negative = [
    /\b(no|not|unable to|cannot|can't|can not|will not|won't|do not|does not|don't|doesn't) (offer |provide |support |be able to )?(visa )?sponsor(ship)?\b/,
    /\bsponsorship (is |will )?(not (be )?|un)(available|offered|provided)\b/,
    /\bnot (able|in a position) to (offer|provide) (visa )?sponsorship\b/,
    /\bwithout (the need for )?(current or future )?(visa )?sponsorship\b/,
    /\bno visa sponsorship\b/,
  ];
  if (negative.some((r) => r.test(t))) return "no";
  const positive = [/\bvisa sponsorship (is )?(available|provided|offered|possible)\b/, /\bwe (can|will|do) sponsor\b/, /\bsponsorship (is )?(available|provided|offered)\b/, /\bwilling to sponsor\b/];
  if (positive.some((r) => r.test(t))) return "yes";
  return "unknown";
}

function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function toIso(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  const d = typeof v === "number" ? new Date(v) : new Date(String(v));
  return isNaN(d.getTime()) ? null : d.toISOString();
}

function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

function snippetOf(text: string | null): string | null {
  if (!text) return null;
  const s = text.replace(/\s+/g, " ").trim();
  return s.length > 280 ? s.slice(0, 279) + "…" : s;
}

// ── Adapter normalisers ──────────────────────────────────────────────────

/** Normalise an Adzuna search response (https://developer.adzuna.com). Predicted salaries are dropped (estimates, not stated pay). */
export function normalizeAdzuna(data: unknown, country: string): NormalizedJob[] {
  const results = ((data as { results?: unknown[] })?.results ?? []) as Record<string, any>[];
  const currency = ADZUNA_COUNTRIES[country]?.currency ?? null;
  return results
    .filter((r) => r && typeof r.redirect_url === "string" && typeof r.title === "string")
    .map((r) => {
      const description = r.description ? htmlToText(String(r.description)) : null;
      const predicted = String(r.salary_is_predicted ?? "0") === "1";
      const title = htmlToText(String(r.title));
      const location = r.location?.display_name ? String(r.location.display_name) : null;
      return {
        source: "adzuna" as const,
        sourceUrl: String(r.redirect_url),
        title,
        company: r.company?.display_name ? String(r.company.display_name) : null,
        location,
        remoteType: detectRemoteType(title, location, description),
        seniority: detectSeniority(title),
        postedAt: toIso(r.created),
        salaryMin: predicted ? null : num(r.salary_min),
        salaryMax: predicted ? null : num(r.salary_max),
        currency: !predicted && (num(r.salary_min) !== null || num(r.salary_max) !== null) ? currency : null,
        sponsorship: detectSponsorship(description),
        snippet: snippetOf(description),
        description,
        // Aggregated listing: present in Adzuna's index, but not verified on the employer's site.
        postingStatus: "unknown" as const,
        department: r.category?.label ?? null,
      };
    });
}

/** Normalise a Greenhouse job board response (boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true). */
export function normalizeGreenhouse(data: unknown, token: string): NormalizedJob[] {
  const jobs = ((data as { jobs?: unknown[] })?.jobs ?? []) as Record<string, any>[];
  return jobs
    .filter((j) => j && typeof j.absolute_url === "string" && typeof j.title === "string")
    .map((j) => {
      const description = j.content ? htmlToText(decodeEntities(String(j.content))) : null;
      const location = j.location?.name ? String(j.location.name) : null;
      const title = String(j.title);
      return {
        source: "greenhouse" as const,
        sourceUrl: String(j.absolute_url),
        title,
        company: j.company_name ? String(j.company_name) : token,
        location,
        remoteType: detectRemoteType(location, title),
        seniority: detectSeniority(title),
        postedAt: toIso(j.first_published ?? j.updated_at),
        salaryMin: null,
        salaryMax: null,
        currency: null,
        sponsorship: detectSponsorship(description),
        snippet: snippetOf(description),
        description,
        postingStatus: "active" as const, // listed on the employer's live board at retrieval time
        department: Array.isArray(j.departments) && j.departments[0]?.name ? String(j.departments[0].name) : null,
      };
    });
}

/** Normalise a Lever postings response (api.lever.co/v0/postings/{token}?mode=json). */
export function normalizeLever(data: unknown, token: string): NormalizedJob[] {
  const posts = (Array.isArray(data) ? data : []) as Record<string, any>[];
  return posts
    .filter((p) => p && typeof p.hostedUrl === "string" && typeof p.text === "string")
    .map((p) => {
      const lists = Array.isArray(p.lists) ? p.lists.map((l: any) => `${l.text ?? ""}\n${l.content ? htmlToText(String(l.content)) : ""}`).join("\n") : "";
      const description = [p.descriptionPlain ?? (p.description ? htmlToText(String(p.description)) : ""), lists, p.additionalPlain ?? ""].filter(Boolean).join("\n\n").trim() || null;
      const location = p.categories?.location ? String(p.categories.location) : null;
      const title = String(p.text);
      const wt = workplaceTypeToRemote(p.workplaceType);
      const sr = p.salaryRange ?? null;
      return {
        source: "lever" as const,
        sourceUrl: String(p.hostedUrl),
        title,
        company: token,
        location,
        remoteType: wt !== "unknown" ? wt : detectRemoteType(location, title),
        seniority: detectSeniority(title),
        postedAt: toIso(p.createdAt),
        salaryMin: sr ? num(sr.min) : null,
        salaryMax: sr ? num(sr.max) : null,
        currency: sr?.currency ? String(sr.currency) : null,
        sponsorship: detectSponsorship(description),
        snippet: snippetOf(description),
        description,
        postingStatus: "active" as const,
        department: p.categories?.team ? String(p.categories.team) : null,
      };
    });
}

/** Normalise an Ashby job board response (api.ashbyhq.com/posting-api/job-board/{token}?includeCompensation=true). */
export function normalizeAshby(data: unknown, token: string): NormalizedJob[] {
  const jobs = ((data as { jobs?: unknown[] })?.jobs ?? []) as Record<string, any>[];
  return jobs
    .filter((j) => j && j.isListed !== false && typeof (j.jobUrl ?? j.applyUrl) === "string" && typeof j.title === "string")
    .map((j) => {
      const description = j.descriptionPlain ? String(j.descriptionPlain) : j.descriptionHtml ? htmlToText(String(j.descriptionHtml)) : null;
      const location = j.location ? String(j.location) : null;
      const title = String(j.title);
      const salary = (j.compensation?.summaryComponents ?? []).find((c: any) => c?.compensationType === "Salary");
      const wt = workplaceTypeToRemote(j.workplaceType);
      return {
        source: "ashby" as const,
        sourceUrl: String(j.jobUrl ?? j.applyUrl),
        title,
        company: token,
        location,
        remoteType: wt !== "unknown" ? wt : j.isRemote === true ? "remote" : detectRemoteType(location, title),
        seniority: detectSeniority(title),
        postedAt: toIso(j.publishedAt),
        salaryMin: salary ? num(salary.minValue) : null,
        salaryMax: salary ? num(salary.maxValue) : null,
        currency: salary?.currencyCode ? String(salary.currencyCode) : null,
        sponsorship: detectSponsorship(description),
        snippet: snippetOf(description),
        description,
        postingStatus: "active" as const,
        department: j.department ? String(j.department) : (j.team ?? null),
      };
    });
}

/** Normalise web search hits. These are snippets, never confirmed vacancies. */
export function normalizeSearchHits(hits: { url: string; title: string; snippet: string | null; publishedAt: string | null }[], isFixture: boolean): NormalizedJob[] {
  return hits
    .filter((h) => /^https?:\/\//.test(h.url) && h.title)
    .map((h) => ({
      source: "web_search" as const,
      sourceUrl: h.url,
      title: h.title.replace(/\s+/g, " ").trim().slice(0, 300),
      company: null,
      location: null,
      remoteType: detectRemoteType(h.title, h.snippet),
      seniority: detectSeniority(h.title),
      postedAt: null, // the page date from a search engine is not a confirmed posting date
      salaryMin: null,
      salaryMax: null,
      currency: null,
      sponsorship: detectSponsorship(h.snippet),
      snippet: h.snippet,
      description: null,
      postingStatus: "snippet_unverified" as const,
      isFixture,
    }));
}

// ── Dedup ────────────────────────────────────────────────────────────────

/** Canonical URL for a discovered job; pasted entries without a link get a content-derived key. */
export function canonicalJobUrl(sourceUrl: string | null | undefined, fallbackText?: string | null): string {
  const c = canonicalizeUrl(sourceUrl ?? null);
  if (c) return c;
  return `manual:${contentHash(fallbackText ?? "").slice(0, 32)}`;
}

/** Employer/title/location key. Null when the employer is unknown (too weak to dedup on). */
export function employerTitleLocationKey(j: { company: string | null; title: string; location: string | null }): string | null {
  const company = j.company ? normalizeName(j.company) : "";
  if (!company) return null;
  return sha256(`${company}|${normalizeTerm(j.title)}|${normalizeTerm(j.location ?? "")}`);
}

/** Content hash of a description; null when too short to be a reliable duplicate signal. */
export function descriptionHash(description: string | null | undefined): string | null {
  if (!description || description.replace(/\s+/g, " ").trim().length < 200) return null;
  return contentHash(description);
}

export interface ExistingKeys {
  canonicalUrls: Set<string>;
  etlKeys: Set<string>;
  contentHashes: Set<string>;
}

export type DedupDecision = { kind: "new" } | { kind: "same_url" } | { kind: "duplicate"; reason: "employer_title_location" | "content_hash" | "batch" };

/** Decide whether a normalised result is new, the same URL (refresh) or a duplicate by employer/title/location/content. */
export function dedupDecision(j: NormalizedJob, existing: ExistingKeys): DedupDecision {
  const url = canonicalJobUrl(j.sourceUrl, j.description ?? j.snippet);
  if (existing.canonicalUrls.has(url)) return { kind: "same_url" };
  const etl = employerTitleLocationKey(j);
  if (etl && existing.etlKeys.has(etl)) return { kind: "duplicate", reason: "employer_title_location" };
  const ch = descriptionHash(j.description);
  if (ch && existing.contentHashes.has(ch)) return { kind: "duplicate", reason: "content_hash" };
  return { kind: "new" };
}

/** Remove duplicates inside a single batch (same canonical URL / employer-title-location / content). */
export function dedupeBatch(jobs: NormalizedJob[]): NormalizedJob[] {
  const keys: ExistingKeys = { canonicalUrls: new Set(), etlKeys: new Set(), contentHashes: new Set() };
  const out: NormalizedJob[] = [];
  for (const j of jobs) {
    if (dedupDecision(j, keys).kind !== "new") continue;
    out.push(j);
    keys.canonicalUrls.add(canonicalJobUrl(j.sourceUrl, j.description ?? j.snippet));
    const etl = employerTitleLocationKey(j);
    if (etl) keys.etlKeys.add(etl);
    const ch = descriptionHash(j.description);
    if (ch) keys.contentHashes.add(ch);
  }
  return out;
}

// ── Query & filters ──────────────────────────────────────────────────────

/** Board listings contain every job; keep those whose title/department mention any query word. Empty query keeps all. */
const QUERY_STOP = new Set(["and", "the", "of", "in", "job", "jobs", "role", "roles", "position"]);
/** Seniority words narrow nothing on their own: "senior product manager" still finds "Product Manager". */
const QUERY_SOFT = new Set(["senior", "sr", "junior", "jr", "lead", "staff", "principal", "head", "associate", "mid"]);
const QUERY_ALIASES: Record<string, string> = { pm: "product manager", swe: "software engineer", sde: "software engineer", ml: "machine learning", ux: "ux designer" };

/**
 * Does a board listing match the search? Alternatives split on "," or " or " (any may match);
 * within one alternative every meaningful word must appear in the title or department.
 */
export function matchesQuery(j: NormalizedJob, query: string): boolean {
  const hay = new Set(normalizeTerm(`${j.title} ${j.department ?? ""}`).split(" "));
  const alternatives = query
    .split(/,|\bor\b|\|/i)
    .map((alt) => {
      const expanded = normalizeTerm(alt)
        .split(" ")
        .map((w) => QUERY_ALIASES[w] ?? w)
        .join(" ");
      return expanded.split(" ").filter((w) => w.length >= 2 && !QUERY_STOP.has(w) && !QUERY_SOFT.has(w));
    })
    .filter((words) => words.length);
  if (!alternatives.length) return true;
  return alternatives.some((words) => words.every((w) => hay.has(w)));
}

const COUNTRY_ALIASES: Record<string, string[]> = {
  gb: ["united kingdom", "uk", "england", "scotland", "wales", "northern ireland", "great britain", "london", "manchester", "edinburgh"],
  us: ["united states", "usa", "us", "u.s", "america", "new york", "san francisco", "seattle", "austin", "boston", "chicago"],
  ca: ["canada", "toronto", "vancouver", "montreal"],
  de: ["germany", "deutschland", "berlin", "munich", "münchen", "hamburg"],
  au: ["australia", "sydney", "melbourne", "brisbane"],
  nl: ["netherlands", "holland", "amsterdam", "rotterdam"],
  sg: ["singapore"],
  in: ["india", "bangalore", "bengaluru", "mumbai", "delhi", "hyderabad", "pune", "chennai"],
  ae: ["united arab emirates", "uae", "dubai", "abu dhabi"],
};

function locationMatchesCountry(location: string, country: string): boolean {
  const loc = ` ${normalizeTerm(location)} `;
  const names = [...(COUNTRY_ALIASES[country] ?? []), ADZUNA_COUNTRIES[country]?.name.toLowerCase() ?? ""].filter(Boolean);
  return names.some((n) => loc.includes(` ${normalizeTerm(n)} `)) || loc.includes(` ${country} `);
}

/**
 * Apply filters. Only results whose KNOWN attributes conflict with a filter are excluded; results with unknown
 * values are kept (and labelled in the UI). Sponsorship is the exception: the filter states exactly which of
 * yes / no / unknown to keep, so unknown is never conflated with no.
 */
export function applyFilters(jobs: NormalizedJob[], f: DiscoveryFilters, now: Date = new Date()): NormalizedJob[] {
  return jobs.filter((j) => {
    const hay = normalizeTerm(`${j.title} ${j.department ?? ""} ${j.description ?? j.snippet ?? ""}`);
    if (f.titles?.length) {
      const t = normalizeTerm(j.title);
      if (!f.titles.some((x) => t.includes(normalizeTerm(x)))) return false;
    }
    if (f.domain && !hay.includes(normalizeTerm(f.domain))) return false;
    if (f.country && j.location && j.remoteType !== "remote" && !locationMatchesCountry(j.location, f.country.toLowerCase())) return false;
    if (f.city && j.location && j.remoteType !== "remote" && !normalizeTerm(j.location).includes(normalizeTerm(f.city))) return false;
    if (f.workModels?.length && j.remoteType !== "unknown" && !f.workModels.includes(j.remoteType)) return false;
    if (f.seniority?.length && j.seniority && !f.seniority.includes(j.seniority)) return false;
    if (f.postedWithinDays && j.postedAt) {
      const ageDays = (now.getTime() - Date.parse(j.postedAt)) / 86400_000;
      if (ageDays > f.postedWithinDays) return false;
    }
    if (f.salaryMin) {
      const top = j.salaryMax ?? j.salaryMin;
      const sameCurrency = !f.salaryCurrency || !j.currency || j.currency.toUpperCase() === f.salaryCurrency.toUpperCase();
      if (top !== null && sameCurrency && top < f.salaryMin) return false;
    }
    const sp = f.sponsorship ?? "any";
    if (sp === "yes" && j.sponsorship !== "yes") return false;
    if (sp === "no" && j.sponsorship !== "no") return false;
    if (sp === "unknown" && j.sponsorship !== "unknown") return false;
    if (sp === "yes_or_unknown" && j.sponsorship === "no") return false;
    return true;
  });
}

/** Hosts whose terms restrict automated access. CareerOS never fetches/scrapes them; links are opened manually. */
const RESTRICTED_HOSTS = [/(^|\.)linkedin\.com$/, /(^|\.)indeed\.[a-z.]+$/, /(^|\.)glassdoor\.[a-z.]+$/];
export function isRestrictedHost(url: string): boolean {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return RESTRICTED_HOSTS.some((r) => r.test(h));
  } catch {
    return false;
  }
}

/** Board tokens are slugs; reject anything that could alter the fixed API URL. */
export function isValidBoardToken(token: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(token);
}
