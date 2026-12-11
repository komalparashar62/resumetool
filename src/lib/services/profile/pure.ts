/**
 * Pure, DB-free helpers for the Career Profile area (unit-testable).
 * Deterministic guards around AI output live here: quote verification, number stripping, launch detection.
 */
import { locateQuote } from "../../scoring/spans";
import { DEPLOYED_PATTERNS, parsePartialDate, stageIndex } from "../../profile/rules";
import type { ProjectStatus } from "../../db/schema";

/** Minimum readable content for an imported resume. Below this the file is treated as unreadable/scanned. */
export const MIN_READABLE_CHARS = 120;
export const MIN_READABLE_WORDS = 25;

export function readability(text: string): { readable: boolean; chars: number; words: number } {
  const compact = text.replace(/\s+/g, " ").trim();
  const chars = compact.replace(/\s/g, "").length;
  const words = compact ? compact.split(" ").filter((w) => /[A-Za-zÀ-ɏЀ-ӿ؀-ۿऀ-ॿ一-鿿]{2,}/.test(w)).length : 0;
  return { readable: chars >= MIN_READABLE_CHARS && words >= MIN_READABLE_WORDS, chars, words };
}

/** Normalise extracted text: unify newlines, trim trailing spaces, collapse 3+ blank lines. */
export function cleanExtractedText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Normalise a partial date string from AI/user input to YYYY, YYYY-MM or YYYY-MM-DD.
 * Returns null when the value is empty, "present"/"unknown", or unparseable.
 */
export function normalizePartialDate(s: string | null | undefined): string | null {
  if (!s) return null;
  const t = s.trim();
  if (!t || /^(present|current|now|unknown|n\/a|-)$/i.test(t)) return null;
  const m = /^(\d{4})(?:[-/.](\d{1,2}))?(?:[-/.](\d{1,2}))?$/.exec(t);
  if (!m) return null;
  if (!parsePartialDate(t.replace(/[/.]/g, "-"))) return null;
  const mo = m[2] ? String(Number(m[2])).padStart(2, "0") : null;
  const d = m[3] ? String(Number(m[3])).padStart(2, "0") : null;
  if (mo && (Number(mo) < 1 || Number(mo) > 12)) return null;
  return [m[1], mo, d].filter(Boolean).join("-");
}

/** Extract number tokens ("30", "4.5", "1,200", "2x") from text, normalised (commas removed). */
export function numberTokens(text: string | null | undefined): string[] {
  if (!text) return [];
  const out: string[] = [];
  const re = /\d[\d,]*(?:\.\d+)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push(m[0].replace(/,(?=\d{3}\b)/g, "").replace(/,$/, ""));
  return out;
}

const NUMBER_WORDS = /\b(dozens?|hundreds?|thousands?|millions?|billions?|double[ds]?|tripled?|halved)\b/gi;

/**
 * Deterministic guard: remove any number (or vague quantity word) from `suggestion` that does not appear in
 * `source` (the user's own answer). Returns the cleaned text and the removed tokens so the UI can flag them.
 */
export function stripInventedNumbers(suggestion: string, source: string): { text: string; removed: string[] } {
  const allowed = new Set(numberTokens(source));
  const removed: string[] = [];
  let text = suggestion.replace(/[$€£₹]?\s?\d[\d,]*(?:\.\d+)?\s?(%|percent|x\b|k\b|m\b)?/gi, (match) => {
    const num = numberTokens(match)[0];
    if (num && allowed.has(num)) return match;
    removed.push(match.trim());
    return "[number removed — unsupported]";
  });
  const srcLower = source.toLowerCase();
  text = text.replace(NUMBER_WORDS, (w) => {
    if (srcLower.includes(w.toLowerCase())) return w;
    removed.push(w);
    return "[quantity removed]";
  });
  return { text: text.replace(/\s{2,}/g, " ").trim(), removed };
}

/**
 * Deterministic guard: never imply a launch/deployment the user did not state. Sentences in `suggestion`
 * that assert deployment are dropped unless the user's answer itself states it.
 */
export function stripImpliedLaunch(suggestion: string, source: string): { text: string; removedSentences: string[] } {
  if (DEPLOYED_PATTERNS.test(source)) return { text: suggestion, removedSentences: [] };
  const sentences = suggestion.split(/(?<=[.!?])\s+/);
  const kept: string[] = [];
  const removedSentences: string[] = [];
  for (const s of sentences) {
    if (DEPLOYED_PATTERNS.test(s)) removedSentences.push(s);
    else kept.push(s);
  }
  return { text: kept.join(" ").trim(), removedSentences };
}

/** Apply both mining guards. Returns null text when nothing safe remains. */
export function guardSuggestion(suggestion: string | null | undefined, answer: string): { text: string | null; flags: string[] } {
  if (!suggestion || !suggestion.trim()) return { text: null, flags: [] };
  const flags: string[] = [];
  const launch = stripImpliedLaunch(suggestion, answer);
  for (const s of launch.removedSentences) flags.push(`Removed a sentence implying a launch/deployment you did not state: "${s}"`);
  const nums = stripInventedNumbers(launch.text, answer);
  for (const n of nums.removed) flags.push(`Removed "${n}" — this quantity does not appear in your answer`);
  const text = nums.text.trim();
  return { text: text ? text : null, flags };
}

/** True when the value is a real, confirmed metric value (not blank, "unknown", "tbd", "?", or a removal marker). */
export function isConfirmedMetricValue(v: string | null | undefined): boolean {
  if (!v) return false;
  const t = v.trim();
  if (!t) return false;
  if (/^(unknown|tbd|tbc|n\/a|na|\?+|-+|not measured|unconfirmed|approx\.?|~)$/i.test(t)) return false;
  if (t.includes("[number removed")) return false;
  return true;
}

/** Stable topic key for mining-question dedupe. */
export function miningTopicKey(targetType: string, targetId: string | null, focus: string, topic: string): string {
  const slug = topic
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
  return `${targetType}:${targetId ?? "general"}:${focus}:${slug || focus}`;
}

export function normalizeQuestion(q: string): string {
  return q
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export const MINING_FOCUSES = ["ownership", "scope", "outcome", "baseline", "challenge"] as const;
export type MiningFocus = (typeof MINING_FOCUSES)[number] | "skill";

/** Heuristic used when AI is unavailable or for unknown/not-measured answers. */
export function classifyGapDeterministic(answerState: string, answer: string | null): "missing_skill" | "missing_documentation" | "unknown" {
  if (answerState === "unknown" || answerState === "not_measured") return "missing_documentation";
  if (answer && /\b(never|no experience|haven'?t|have not|did not|didn'?t|not done|not worked)\b/i.test(answer)) return "missing_skill";
  return "unknown";
}

// ───────────────────────────── Extraction post-processing ─────────────────────────────

export interface ExtractedMeta {
  source_quote: string | null;
  confidence: number;
  uncertain_fields: string[];
}

export interface CheckedMeta {
  confidence: number;
  sourceSpan: string | null;
  uncertainFields: string[];
}

/**
 * Verify an AI-extracted item against the raw resume text: its source quote must exist in the text
 * (whitespace/case tolerant). Unverifiable quotes lower confidence and mark the item uncertain.
 */
export function verifyExtractedItem(raw: string, meta: ExtractedMeta): CheckedMeta {
  let confidence = Number.isFinite(meta.confidence) ? Math.min(1, Math.max(0, meta.confidence)) : 0.5;
  const uncertain = new Set(meta.uncertain_fields ?? []);
  let sourceSpan: string | null = null;
  const loc = locateQuote(raw, meta.source_quote);
  if (loc) sourceSpan = raw.slice(loc.start, loc.end);
  else {
    confidence = Math.min(confidence, 0.3);
    uncertain.add("source_quote");
  }
  if (confidence < 0.6) uncertain.add("confidence");
  return { confidence: Math.round(confidence * 100) / 100, sourceSpan, uncertainFields: [...uncertain] };
}

/** True when the number in a metric value literally appears in the raw text. */
export function metricInText(raw: string, value: string | null | undefined): boolean {
  if (!value) return false;
  const nums = numberTokens(value);
  if (!nums.length) return raw.toLowerCase().includes(value.toLowerCase().trim());
  const rawNums = new Set(numberTokens(raw));
  return nums.every((n) => rawNums.has(n));
}

/** Does the evidence record contain a result (a metric value or an asserted outcome)? Used by story drafting. */
export function evidenceHasResult(ev: { metricValue?: string | null; outcomeStage?: ProjectStatus | null; claim: string }): boolean {
  if (isConfirmedMetricValue(ev.metricValue)) return true;
  if (ev.outcomeStage && stageIndex(ev.outcomeStage) >= stageIndex("deployed")) return true;
  return false;
}

/** Compare a project's claimable stage against an evidence outcome stage. */
export function stageExceeds(stage: ProjectStatus | null | undefined, claimable: ProjectStatus | null | undefined): boolean {
  if (!stage) return false;
  return stageIndex(stage) > stageIndex(claimable ?? null);
}

export function formatMonths(months: number): string {
  const y = Math.floor(months / 12);
  const m = months % 12;
  const parts = [];
  if (y) parts.push(`${y} yr${y === 1 ? "" : "s"}`);
  if (m || !y) parts.push(`${m} mo${m === 1 ? "" : "s"}`);
  return parts.join(" ");
}

export const SUGGESTED_PROJECT_NAMES = ["DLMS", "D2i", "CORE", "CCMS", "Colorplast website"];
