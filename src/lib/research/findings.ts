/**
 * Pure validation/normalisation of AI research findings (company and country research).
 * The AI output is untrusted: aliases are checked against the sources we actually retrieved,
 * findings without sources become "unverified", review/forum content becomes "opinion",
 * and sensitive sections (compensation, sponsorship) require a credible source or become unknowns.
 */
import type { Finding } from "../db/schema";
import { classifySource, isOlderThanMonths, isOpinionKind, toIsoDate, type SourceKind } from "./sources";

export const COMPANY_SECTIONS = [
  { key: "overview", label: "Company overview", query: "company overview" },
  { key: "products", label: "Products and customers", query: "products customers" },
  { key: "business_model", label: "Business model", query: "business model revenue" },
  { key: "competitors", label: "Competitors", query: "competitors" },
  { key: "leadership", label: "Leadership", query: "leadership team CEO" },
  { key: "recent_developments", label: "Recent developments", query: "news announcement" },
  { key: "financials", label: "Financial health and funding", query: "funding revenue annual report" },
  { key: "workplace", label: "Workplace practices and reviews", query: "employee reviews culture" },
  { key: "compensation", label: "Compensation", query: "product manager salary" },
  { key: "hiring_process", label: "Hiring process", query: "product manager interview process" },
  { key: "international_hiring", label: "International hiring and sponsorship", query: "visa sponsorship international hiring" },
] as const;

export type CompanySectionKey = (typeof COMPANY_SECTIONS)[number]["key"];

/** Sections where an unsupported claim must be reported as unknown rather than estimated. */
export const SENSITIVE_SECTIONS = new Set(["compensation", "international_hiring", "visa", "sponsorship"]);

export interface RawFinding {
  ref?: string | null;
  section: string;
  claim: string;
  sources: string[];
  type: string;
  confidence: string;
  event_date?: string | null;
  jurisdiction?: string | null;
}

export interface AliasedSource {
  alias: string;
  id: string;
  url: string | null;
  publishedAt: string | null;
  origin: string;
  kind?: SourceKind;
}

export interface NormalizeOptions {
  sections: readonly { key: string; label: string }[];
  companyDomain?: string | null;
  now?: Date;
  staleMonths?: number;
  sensitiveSections?: Set<string>;
  newId?: () => string;
}

export interface NormalizedFindings {
  findings: (Finding & { jurisdiction?: string | null; ref?: string | null })[];
  unknowns: string[];
  conflicts: { description: string; findingIds: string[] }[];
  warnings: string[];
}

/** Return validation errors for unknown source aliases (used as runStructured `validate`). */
export function unknownSourceAliasErrors(findings: { sources: string[] }[], known: Set<string>): string[] {
  const errs: string[] = [];
  for (const f of findings) for (const a of f.sources) if (!known.has(a.trim())) errs.push(`unknown source id ${a}`);
  return errs;
}

const TYPES = new Set(["fact", "opinion", "estimate", "unverified"]);
const CONFIDENCE = new Set(["high", "medium", "low"]);

let counter = 0;
const defaultId = () => `f_${Date.now().toString(36)}_${(counter++).toString(36)}`;

/**
 * Deterministically post-process findings. Never trusts the model's labels blindly:
 * - unknown aliases are dropped (they should already be rejected by validation);
 * - no remaining source → type "unverified", confidence "low";
 * - only review/forum sources → type "opinion" (confidence at most medium);
 * - sensitive sections without a credible (non-opinion) source → removed and reported as unknown;
 * - newest source older than ~18 months → stale.
 */
export function normalizeFindings(
  raw: RawFinding[],
  rawUnknowns: string[],
  rawConflicts: { description: string; refs: string[] }[],
  sources: AliasedSource[],
  opts: NormalizeOptions,
): NormalizedFindings {
  const now = opts.now ?? new Date();
  const mkId = opts.newId ?? defaultId;
  const sensitive = opts.sensitiveSections ?? SENSITIVE_SECTIONS;
  const byAlias = new Map(sources.map((s) => [s.alias, { ...s, kind: s.kind ?? classifySource(s.url, { companyDomain: opts.companyDomain, origin: s.origin }) }]));
  const sectionKeys = new Set(opts.sections.map((s) => s.key));
  const labelOf = (k: string) => opts.sections.find((s) => s.key === k)?.label ?? k;
  const findings: NormalizedFindings["findings"] = [];
  const unknowns: string[] = [];
  const warnings: string[] = [];
  const refToId = new Map<string, string>();
  const sensitiveDropped = new Set<string>();

  for (const f of raw) {
    const claim = (f.claim ?? "").trim();
    if (!claim) continue;
    const section = sectionKeys.has(f.section) ? f.section : "other";
    const aliases = [...new Set(f.sources.map((a) => a.trim()))].filter((a) => byAlias.has(a));
    if (aliases.length < f.sources.length) warnings.push(`Dropped unknown source reference(s) on a ${labelOf(section)} finding.`);
    const srcs = aliases.map((a) => byAlias.get(a)!);
    let type = (TYPES.has(f.type) ? f.type : "unverified") as Finding["type"];
    let confidence = (CONFIDENCE.has(f.confidence) ? f.confidence : "low") as Finding["confidence"];
    const credible = srcs.filter((s) => !isOpinionKind(s.kind));

    if (sensitive.has(section) && credible.length === 0) {
      sensitiveDropped.add(section);
      continue;
    }
    if (srcs.length === 0) {
      type = "unverified";
      confidence = "low";
    } else if (credible.length === 0) {
      type = "opinion";
      if (confidence === "high") confidence = "medium";
    } else if (type === "unverified") {
      // model said unverified even with a source: keep its caution
      confidence = confidence === "high" ? "medium" : confidence;
    }
    const dates = srcs.map((s) => toIsoDate(s.publishedAt)).filter((d): d is string => !!d);
    const newest = dates.sort().at(-1) ?? null;
    const stale = newest ? isOlderThanMonths(newest, now, opts.staleMonths) : false;
    const id = mkId();
    if (f.ref) refToId.set(f.ref, id);
    findings.push({
      id,
      section,
      claim,
      sourceIds: srcs.map((s) => s.id),
      type,
      confidence,
      eventDate: toIsoDate(f.event_date ?? null) ?? (f.event_date?.trim() || null),
      stale,
      ...(f.jurisdiction !== undefined ? { jurisdiction: f.jurisdiction ?? null } : {}),
    });
  }

  for (const s of sensitiveDropped) unknowns.push(`${labelOf(s)}: unknown — no credible source states this, so no estimate is given.`);
  for (const u of rawUnknowns) {
    const t = u.trim();
    if (t && !unknowns.includes(t)) unknowns.push(t);
  }
  for (const s of opts.sections) {
    if (!findings.some((f) => f.section === s.key) && !unknowns.some((u) => u.startsWith(`${s.label}:`))) {
      unknowns.push(`${s.label}: unknown — no sourced information found.`);
    }
  }

  const conflicts: NormalizedFindings["conflicts"] = [];
  for (const c of rawConflicts) {
    const ids = c.refs.map((r) => refToId.get(r.trim())).filter((x): x is string => !!x);
    if (!c.description?.trim()) continue;
    conflicts.push({ description: c.description.trim(), findingIds: ids });
    for (const id of ids) {
      const f = findings.find((x) => x.id === id);
      if (f) f.conflictsWith = ids.filter((o) => o !== id);
    }
  }
  return { findings, unknowns, conflicts, warnings };
}

/** Deterministic guard for country research: never claim personal visa eligibility. */
export function claimsPersonalEligibility(text: string): boolean {
  return /\b(you|the user|the candidate)\s+(are|is|will be|would be|should be)\s+(eligible|qualified|guaranteed)\b/i.test(text) || /\byou\s+(qualify|will qualify|can definitely)\b/i.test(text);
}
