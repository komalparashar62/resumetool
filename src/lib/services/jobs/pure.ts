/**
 * Pure (DB-free) helpers for job intake, duplicate detection, keyword text building, red-flag verification
 * and preference fit. Kept free of server-only imports so they are unit-testable.
 */
import type { JobMetadata, RedFlag, ResumeContent, MatchState } from "../../db/schema";
import { normalizeTerm, containsTerm } from "../../scoring/keywords";
import { locateQuote } from "../../scoring/spans";
import { htmlToText } from "../../search/html";
import { normalizeName } from "../../util";

// ───────────────────────────── Types ─────────────────────────────

export type DuplicateReason = "same_url" | "same_company_title_location" | "same_content";

export interface DuplicateCandidate {
  jobId: string;
  title: string;
  companyName: string | null;
  locationText: string | null;
  status: string;
  archived: boolean;
  createdAt: string;
  reasons: DuplicateReason[];
  reasonText: string;
}

export interface MatchBase {
  state: MatchState;
  evidenceIds: string[];
  rationale: string | null;
  gapType: string | null;
}
export interface MatchOverride {
  state: MatchState;
  evidenceIds: string[];
  rationale: string | null;
  at: string;
  /** The assessed (pre-override) match, restored when the override is cleared. */
  base?: MatchBase | null;
}
export interface EligibilityOverride {
  state: "meets" | "does_not_meet" | "unknown" | "not_applicable";
  note: string | null;
  at: string;
}

/** Extra keys we keep in the jobs.metadata JSON column (in addition to the shared JobMetadata fields). */
export interface JobMetaExt extends JobMetadata {
  /** Fields the user set explicitly; extraction must not overwrite them. */
  userOverrides?: { title?: boolean; company?: boolean; location?: boolean; workModel?: boolean; seniority?: boolean; language?: boolean };
  /** Suggested locale target from a single clear location. Never applied without user confirmation. */
  countryCodeSuggestion?: string | null;
  /** Structured data from a JSON-LD JobPosting found at the source URL. */
  jsonLd?: { title: string | null; company: string | null; locations: string[]; datePosted: string | null; validThrough: string | null; employmentType: string | null; workModel: string | null; compensation: string | null } | null;
  /** Manual match-state overrides keyed by requirement dedupKey (survive reruns and new JD versions). */
  matchOverrides?: Record<string, MatchOverride>;
  /** Manual eligibility overrides keyed by eligibilityKey(). */
  eligibilityOverrides?: Record<string, EligibilityOverride>;
  extractedAt?: string | null;
  extractionModel?: string | null;
  extractionPromptVersion?: string | null;
}

export interface PreferenceFitRow {
  factor: string;
  job: string | null;
  preference: string | null;
  state: "match" | "partial" | "mismatch" | "unknown";
}

// ───────────────────────────── Duplicate detection ─────────────────────────────

/** Normalised company + title + location identity; null when company or title is missing. */
export function jobIdentityKey(company: string | null | undefined, title: string | null | undefined, location: string | null | undefined): string | null {
  const c = normalizeName(company ?? "");
  const t = normalizeTerm(title ?? "");
  if (!c || !t) return null;
  return [c, t, normalizeTerm(location ?? "")].join("|");
}

export interface DuplicateSubject {
  id?: string | null;
  canonicalUrl: string | null;
  contentHashes: string[];
  companyName: string | null;
  title: string | null;
  locationText: string | null;
}
export interface DuplicatePool extends DuplicateSubject {
  id: string;
  title: string;
  status: string;
  archivedAt: string | null;
  duplicateDecision: string | null;
  duplicateOfJobId: string | null;
  createdAt: string;
}

const REASON_TEXT: Record<DuplicateReason, string> = {
  same_url: "same job posting URL",
  same_company_title_location: "same company, title and location",
  same_content: "identical job description text",
};

/**
 * Likely duplicates (never merged automatically): same canonical URL, same normalised company+title+location,
 * or same JD content hash. Jobs already merged into another job are skipped, as are pairs the user marked distinct.
 */
export function detectDuplicates(subject: DuplicateSubject, pool: DuplicatePool[]): DuplicateCandidate[] {
  const key = jobIdentityKey(subject.companyName, subject.title, subject.locationText);
  const hashes = new Set(subject.contentHashes.filter(Boolean));
  const out: DuplicateCandidate[] = [];
  for (const o of pool) {
    if (subject.id && o.id === subject.id) continue;
    if (o.duplicateDecision === "merged") continue;
    if (subject.id && o.duplicateDecision === "retained_distinct" && o.duplicateOfJobId === subject.id) continue;
    const reasons: DuplicateReason[] = [];
    if (subject.canonicalUrl && o.canonicalUrl && subject.canonicalUrl === o.canonicalUrl) reasons.push("same_url");
    const okey = jobIdentityKey(o.companyName, o.title, o.locationText);
    if (key && okey && key === okey) reasons.push("same_company_title_location");
    if (o.contentHashes.some((h) => hashes.has(h))) reasons.push("same_content");
    if (!reasons.length) continue;
    out.push({
      jobId: o.id,
      title: o.title,
      companyName: o.companyName,
      locationText: o.locationText,
      status: o.status,
      archived: !!o.archivedAt,
      createdAt: o.createdAt,
      reasons,
      reasonText: `Possible duplicate: ${reasons.map((r) => REASON_TEXT[r]).join("; ")}.`,
    });
  }
  return out.sort((a, b) => b.reasons.length - a.reasons.length || a.createdAt.localeCompare(b.createdAt));
}

// ───────────────────────────── Keyword text ─────────────────────────────

/** Plain text of a resume version for keyword coverage: contact, section titles, item headings and entry texts. */
export function resumeContentToText(content: ResumeContent | null | undefined): string {
  if (!content) return "";
  const parts: string[] = [];
  const c = content.contact;
  if (c) parts.push(...[c.name, c.location].filter((x): x is string => !!x));
  for (const s of content.sections ?? []) {
    if (s.title) parts.push(s.title);
    for (const it of s.items ?? []) {
      parts.push(...[it.heading, it.subheading].filter((x): x is string => !!x));
      for (const e of it.entries ?? []) if (e.text) parts.push(e.text);
    }
  }
  return parts.join("\n");
}

// ───────────────────────────── Intake helpers ─────────────────────────────

/** Split a location string listing several locations ("Berlin; London / Remote or Amsterdam"). Commas are kept ("Berlin, Germany"). */
export function splitLocations(text: string | null | undefined): string[] {
  if (!text) return [];
  const parts = text
    .split(/\s*(?:;|\||\/|\n|•|\bor\b|\band\b)\s*/i)
    .map((s) => s.replace(/^[\s,.-]+|[\s,.-]+$/g, "").trim())
    .filter((s) => s.length > 1);
  return [...new Set(parts)];
}

/** First meaningful line of a JD (used as a provisional title until extraction or the user sets one). */
export function provisionalTitle(text: string): string {
  const line = text
    .split(/\n/)
    .map((l) => l.replace(/^[\s#*•-]+/, "").trim())
    .find((l) => l.length >= 3);
  const t = (line ?? "Job description").replace(/^(job\s*title|position|role)\s*:\s*/i, "");
  return t.length > 120 ? t.slice(0, 117) + "…" : t;
}

const asStr = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);

function placeToString(p: unknown): string | null {
  if (!p) return null;
  if (typeof p === "string") return p.trim() || null;
  if (typeof p !== "object") return null;
  const o = p as Record<string, unknown>;
  const addr = (o.address ?? o) as Record<string, unknown> | string;
  if (typeof addr === "string") return addr.trim() || null;
  const country = addr.addressCountry && typeof addr.addressCountry === "object" ? asStr((addr.addressCountry as Record<string, unknown>).name) : asStr(addr.addressCountry);
  const bits = [asStr(addr.addressLocality), asStr(addr.addressRegion), country].filter((x): x is string => !!x);
  return bits.length ? [...new Set(bits)].join(", ") : asStr(o.name);
}

/** Map schema.org JobPosting JSON-LD to job fields (only what is stated). */
export function mapJobPosting(jp: Record<string, unknown> | null | undefined) {
  if (!jp) return null;
  const org = jp.hiringOrganization;
  const company = typeof org === "string" ? org.trim() || null : org && typeof org === "object" ? asStr((org as Record<string, unknown>).name) : null;
  const locRaw = Array.isArray(jp.jobLocation) ? jp.jobLocation : jp.jobLocation ? [jp.jobLocation] : [];
  const locations = [...new Set(locRaw.map(placeToString).filter((x): x is string => !!x))];
  const locType = asStr(jp.jobLocationType);
  const workModel = locType && /telecommute/i.test(locType) ? "remote" : null;
  const descHtml = asStr(jp.description);
  const description = descHtml ? (/<[a-z][\s\S]*>/i.test(descHtml) ? htmlToText(descHtml) : descHtml) : null;
  let compensation: string | null = null;
  const bs = jp.baseSalary as Record<string, unknown> | undefined;
  if (bs && typeof bs === "object") {
    const cur = asStr(bs.currency);
    const val = bs.value as Record<string, unknown> | number | undefined;
    if (typeof val === "number") compensation = `${cur ?? ""} ${val}`.trim();
    else if (val && typeof val === "object") {
      const min = asStr(val.minValue);
      const max = asStr(val.maxValue);
      const single = asStr(val.value);
      const unit = asStr(val.unitText);
      const range = min && max ? `${min}–${max}` : (single ?? min ?? max);
      if (range) compensation = `${cur ?? ""} ${range}${unit ? ` per ${unit.toLowerCase()}` : ""}`.trim();
    }
  }
  const employmentType = Array.isArray(jp.employmentType) ? jp.employmentType.map(asStr).filter(Boolean).join(", ") || null : asStr(jp.employmentType);
  return {
    title: asStr(jp.title),
    company,
    locations,
    description,
    datePosted: asStr(jp.datePosted),
    validThrough: asStr(jp.validThrough),
    employmentType,
    workModel,
    compensation,
  };
}

// ───────────────────────────── Locale suggestion ─────────────────────────────

const US_STATES = "AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC";
const COUNTRY_PATTERNS: [string, RegExp][] = [
  ["US", new RegExp(`\\b(united states|usa|u\\.s\\.a?\\.?|new york|san francisco|seattle|austin|boston|chicago|los angeles|denver|atlanta)\\b|,\\s*(${US_STATES})\\b`, "i")],
  ["UK", /\b(united kingdom|uk|u\.k\.|england|scotland|wales|northern ireland|great britain|london|manchester|edinburgh|glasgow|bristol|birmingham|leeds|cambridge|oxford)\b/i],
  ["CA", /\b(canada|toronto|vancouver|montreal|montréal|ottawa|calgary)\b/i],
  ["DE", /\b(germany|deutschland|berlin|munich|münchen|hamburg|frankfurt|cologne|köln|stuttgart|düsseldorf)\b/i],
  ["AE", /\b(uae|u\.a\.e\.|united arab emirates|dubai|abu dhabi|sharjah)\b/i],
  ["SG", /\bsingapore\b/i],
  ["AU", /\b(australia|sydney|melbourne|brisbane|canberra|adelaide)\b/i],
  ["IN", /\b(india|bangalore|bengaluru|mumbai|delhi|new delhi|hyderabad|pune|chennai|gurgaon|gurugram|noida|kolkata)\b/i],
  ["NL", /\b(netherlands|the netherlands|holland|amsterdam|rotterdam|utrecht|the hague|den haag|eindhoven)\b/i],
];

/** Suggest a locale code for a single location string (null when unknown or ambiguous). Requires user confirmation. */
export function guessCountryCode(location: string | null | undefined): string | null {
  if (!location) return null;
  const hits = COUNTRY_PATTERNS.filter(([, re]) => re.test(location)).map(([c]) => c);
  // "San Francisco, CA" is California, not Canada.
  const set = new Set(hits.includes("US") && hits.includes("CA") && !/\bcanada\b/i.test(location) ? hits.filter((h) => h !== "CA") : hits);
  return set.size === 1 ? [...set][0] : null;
}

/** Country code for a preference entry that may be a code ("UK") or a name ("Germany"). */
export function countryCodeOf(s: string): string | null {
  const t = s.trim();
  if (/^[A-Za-z]{2}$/.test(t)) {
    const up = t.toUpperCase();
    return up === "GB" ? "UK" : up;
  }
  return guessCountryCode(t);
}

// ───────────────────────────── Red flags ─────────────────────────────

/**
 * Verify AI red flags against the JD: a flag is "explicit" only if its quote is found verbatim (tolerant of
 * whitespace/case). Unverifiable quotes are dropped and the flag is labelled as interpretation.
 */
export function verifyRedFlags(rawText: string, flags: { text: string; quote: string | null; kind: "explicit" | "interpretation"; explanation: string }[]): RedFlag[] {
  return flags.map((f) => {
    const span = f.quote ? locateQuote(rawText, f.quote) : null;
    if (!span) return { text: f.text, quote: null, spanStart: null, spanEnd: null, kind: "interpretation", explanation: f.explanation };
    return { text: f.text, quote: rawText.slice(span.start, span.end), spanStart: span.start, spanEnd: span.end, kind: f.kind, explanation: f.explanation };
  });
}

// ───────────────────────────── Preference fit ─────────────────────────────

const CURRENCY_SYMBOLS: [RegExp, string][] = [
  [/€|\beur\b|\beuros?\b/i, "EUR"],
  [/£|\bgbp\b/i, "GBP"],
  [/₹|\binr\b|\brs\.?\s|\blpa\b|\blakhs?\b/i, "INR"],
  [/\baed\b|\bdhs?\b|\bdirhams?\b/i, "AED"],
  [/\busd\b|\bus\$/i, "USD"],
  [/\bcad\b|\bc\$/i, "CAD"],
  [/\baud\b|\ba\$/i, "AUD"],
  [/\bsgd\b|\bs\$/i, "SGD"],
];

/** Parse a stated compensation range. Returns annual amounts when the period is clear; null when unparseable. */
export function parseCompensation(text: string | null | undefined): { min: number; max: number; currency: string | null; ambiguousDollar: boolean } | null {
  if (!text) return null;
  let currency: string | null = null;
  for (const [re, code] of CURRENCY_SYMBOLS) if (re.test(text)) {
    currency = code;
    break;
  }
  const ambiguousDollar = !currency && /\$/.test(text);
  const lakh = /\blpa\b|\blakhs?\b/i.test(text);
  const nums: number[] = [];
  const re = /(\d{1,3}(?:[,.\s]\d{3})+|\d+(?:\.\d+)?)\s*(k|m|lakhs?|lpa)?\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    let raw = m[1];
    // Treat "70,000" / "70.000" / "70 000" as thousands separators.
    if (/^\d{1,3}([,.\s]\d{3})+$/.test(raw)) raw = raw.replace(/[,.\s]/g, "");
    let n = Number(raw);
    if (!isFinite(n)) continue;
    const suf = (m[2] ?? "").toLowerCase();
    if (suf === "k") n *= 1_000;
    else if (suf === "m") n *= 1_000_000;
    else if (suf.startsWith("lakh") || suf === "lpa" || (lakh && n < 1000)) n *= 100_000;
    if (n >= 1000) nums.push(n);
  }
  if (!nums.length) return null;
  let min = Math.min(...nums);
  let max = Math.max(...nums);
  if (/per\s*(hour|hr)|\/\s*h(ou)?r|hourly/i.test(text)) return null; // hourly → do not annualise silently
  if (/per\s*month|\/\s*month|monthly|p\.?m\.?\b/i.test(text)) {
    min *= 12;
    max *= 12;
  }
  return { min, max, currency, ambiguousDollar };
}

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

/**
 * Deterministic career-preference fit (separate from job fit). Unknowns stay explicit; nothing is guessed.
 */
export function computePreferenceFit(
  job: { title: string; workModel: string | null; locations: string[]; locationText: string | null; countryCode: string | null; metadata: JobMetadata },
  prefs: { workModel: string | null; countries: string[]; compensationMin: number | null; compensationCurrency: string | null; targetRoles: string[]; industries: string[] } | null,
): PreferenceFitRow[] {
  const rows: PreferenceFitRow[] = [];
  const p = prefs ?? { workModel: null, countries: [], compensationMin: null, compensationCurrency: null, targetRoles: [], industries: [] };

  // Work model
  const jm = normWorkModel(job.workModel);
  const pm = normWorkModel(p.workModel);
  let wm: PreferenceFitRow["state"] = "unknown";
  if (jm && pm) {
    if (pm === "flexible" || jm === pm) wm = "match";
    else if ((pm === "remote" && jm === "hybrid") || (pm === "hybrid" && (jm === "remote" || jm === "onsite"))) wm = "partial";
    else wm = "mismatch";
  }
  rows.push({ factor: "Work model", job: jm, preference: pm, state: wm });

  // Location / country
  const jobCodes = job.countryCode && job.countryCode !== "GENERIC" ? [job.countryCode] : job.locations.map(guessCountryCode);
  const prefCodes = p.countries.map(countryCodeOf).filter((x): x is string => !!x);
  let loc: PreferenceFitRow["state"] = "unknown";
  if (prefCodes.length && jobCodes.length) {
    const known = jobCodes.filter((x): x is string => !!x);
    if (known.some((c) => prefCodes.includes(c))) loc = known.every((c) => prefCodes.includes(c)) || job.locations.length <= 1 ? "match" : "partial";
    else if (known.length === jobCodes.length) loc = "mismatch";
  }
  rows.push({ factor: "Location", job: job.locationText ?? (job.locations.length ? job.locations.join(" / ") : null), preference: p.countries.length ? p.countries.join(", ") : null, state: loc });

  // Compensation
  const comp = job.metadata.compensation ?? null;
  const parsed = parseCompensation(comp);
  let cs: PreferenceFitRow["state"] = "unknown";
  let jobComp = comp;
  const prefComp = p.compensationMin != null ? `${p.compensationCurrency ?? ""} ${fmt(p.compensationMin)}+`.trim() : null;
  if (parsed && p.compensationMin != null) {
    const pc = (p.compensationCurrency ?? "").toUpperCase() || null;
    const sameCurrency = parsed.currency && pc ? parsed.currency === pc : false;
    if (sameCurrency) {
      if (parsed.min >= p.compensationMin) cs = "match";
      else if (parsed.max >= p.compensationMin) cs = "partial";
      else cs = "mismatch";
      jobComp = `${comp} (≈ ${parsed.currency} ${fmt(parsed.min)}–${fmt(parsed.max)} per year)`;
    } else {
      jobComp = `${comp} (${parsed.ambiguousDollar ? "currency symbol $ is ambiguous" : parsed.currency ? `in ${parsed.currency}` : "currency not stated"}${pc ? `; preference in ${pc}` : ""} — compare manually or with an FX rate)`;
    }
  }
  rows.push({ factor: "Compensation", job: jobComp, preference: prefComp, state: cs });

  // Target role
  let rs: PreferenceFitRow["state"] = "unknown";
  if (p.targetRoles.length) {
    const nt = normalizeTerm(job.title);
    if (p.targetRoles.some((r) => containsTerm(nt, r))) rs = "match";
    else {
      const words = new Set(nt.split(" ").filter((w) => w.length > 3));
      rs = p.targetRoles.some((r) => normalizeTerm(r).split(" ").some((w) => w.length > 3 && words.has(w))) ? "partial" : "mismatch";
    }
  }
  rows.push({ factor: "Target role", job: job.title, preference: p.targetRoles.length ? p.targetRoles.join(", ") : null, state: rs });

  // Industry
  const ind = job.metadata.industry ?? null;
  let is: PreferenceFitRow["state"] = "unknown";
  if (ind && p.industries.length) {
    const ni = normalizeTerm(ind);
    is = p.industries.some((x) => containsTerm(ni, x) || containsTerm(normalizeTerm(x), ind)) ? "match" : "mismatch";
  }
  rows.push({ factor: "Industry", job: ind, preference: p.industries.length ? p.industries.join(", ") : null, state: is });
  return rows;
}

export function normWorkModel(s: string | null | undefined): string | null {
  if (!s) return null;
  const t = s.toLowerCase();
  if (/flex/.test(t)) return "flexible";
  if (/hybrid/.test(t)) return "hybrid";
  if (/remote|telecommute|work from home|wfh/.test(t)) return "remote";
  if (/on-?site|in-?office|office-based|on site/.test(t)) return "onsite";
  if (/unknown/.test(t)) return null;
  return null;
}

/** Stable key for eligibility overrides: the linked requirement's dedupKey, else the normalised condition. */
export function eligibilityKey(item: { requirementDedupKey?: string | null; condition: string }): string {
  return item.requirementDedupKey ? `req:${item.requirementDedupKey}` : `cond:${normalizeTerm(item.condition)}`;
}
