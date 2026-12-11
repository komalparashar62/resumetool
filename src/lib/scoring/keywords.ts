/**
 * Keyword coverage (FR-07): unique relevant JD terms accurately represented in the current resume
 * ÷ relevant unique terms × 100, with mandatory/preferred breakdown. Separate from job fit.
 */
import type { KeywordCoverage } from "../db/schema";

/** Normalise a term for matching/dedup: lowercase, strip punctuation (keeping + # . in tech names), collapse spaces. */
export function normalizeTerm(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9+#.\s/-]/g, " ")
    .replace(/[\s/-]+/g, " ")
    .replace(/\.(?=\s|$)/g, "")
    .trim();
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** True if the normalised term appears in the normalised text as a whole word/phrase. */
export function containsTerm(normalizedText: string, term: string): boolean {
  const t = normalizeTerm(term);
  if (!t) return false;
  const re = new RegExp(`(^|[^a-z0-9+#])${escapeRe(t)}($|[^a-z0-9+#])`);
  return re.test(normalizedText);
}

export interface KeywordReq {
  term: string;
  normalizedTerm?: string;
  mandatoryState: string;
  category?: string;
  excluded?: boolean;
}

/** Categories that are keyword-like (skills, tools, domains, qualifications). Responsibilities are not keywords. */
export const KEYWORD_CATEGORIES = new Set(["skill", "tool", "domain", "qualification", "language", "soft_skill", "licence"]);

export function computeKeywordCoverage(reqs: KeywordReq[], resumeText: string | null, resumeVersionId: string | null = null): KeywordCoverage {
  const text = normalizeTerm(resumeText ?? "");
  const byTerm = new Map<string, { term: string; mandatoryState: string }>();
  for (const r of reqs) {
    if (r.excluded) continue;
    if (r.category && !KEYWORD_CATEGORIES.has(r.category)) continue;
    const key = normalizeTerm(r.normalizedTerm || r.term);
    if (!key) continue;
    const cur = byTerm.get(key);
    if (!cur || (cur.mandatoryState !== "mandatory" && r.mandatoryState === "mandatory")) byTerm.set(key, { term: r.term, mandatoryState: r.mandatoryState });
  }
  const terms = [...byTerm.entries()].map(([key, v]) => ({ term: v.term, mandatoryState: v.mandatoryState, inResume: resumeText ? containsTerm(text, key) : false }));
  const m = terms.filter((t) => t.mandatoryState === "mandatory");
  const p = terms.filter((t) => t.mandatoryState !== "mandatory");
  const matched = terms.filter((t) => t.inResume).length;
  return {
    percent: resumeText && terms.length ? Math.round((1000 * matched) / terms.length) / 10 : null,
    matched,
    total: terms.length,
    mandatory: { matched: m.filter((t) => t.inResume).length, total: m.length },
    preferred: { matched: p.filter((t) => t.inResume).length, total: p.length },
    terms,
    resumeVersionId,
  };
}
