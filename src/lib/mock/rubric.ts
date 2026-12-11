/**
 * Mock interview rubric helpers (FR-22). All averages are computed here in code, never by the model.
 */
import type { RubricScore } from "../db/schema";

export const RUBRIC_DIMENSIONS = ["relevance", "structure", "reasoning", "clarity", "evidence", "product_thinking"] as const;
export type RubricDimension = (typeof RUBRIC_DIMENSIONS)[number];
export const DIMENSION_LABEL: Record<RubricDimension, string> = {
  relevance: "Relevance",
  structure: "Structure",
  reasoning: "Reasoning",
  clarity: "Clarity",
  evidence: "Evidence",
  product_thinking: "Product thinking",
};

export const ROUNDS = ["recruiter_screen", "hiring_manager", "product_sense", "execution", "analytical", "technical", "behavioural", "case", "final"] as const;
export const DIFFICULTIES = ["easy", "medium", "hard"] as const;

export function isValidScore(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 5;
}

/** Validation errors for a rubric: every dimension exactly once with an integer score 1–5 and text. */
export function validateRubric(rubric: { dimension: string; score: number; reason: string; improvement: string }[]): string[] {
  const errs: string[] = [];
  const seen = new Set<string>();
  for (const r of rubric) {
    if (!(RUBRIC_DIMENSIONS as readonly string[]).includes(r.dimension)) errs.push(`unknown dimension ${r.dimension}`);
    if (seen.has(r.dimension)) errs.push(`duplicate dimension ${r.dimension}`);
    seen.add(r.dimension);
    if (!isValidScore(r.score)) errs.push(`score for ${r.dimension} must be an integer 1-5`);
    if (!r.reason?.trim()) errs.push(`missing reason for ${r.dimension}`);
    if (!r.improvement?.trim()) errs.push(`missing improvement for ${r.dimension}`);
  }
  for (const d of RUBRIC_DIMENSIONS) if (!seen.has(d)) errs.push(`missing dimension ${d}`);
  return errs;
}

/** Feedback must not judge personality, infer confidence/audio, or predict hiring outcomes. */
export const JUDGEMENT_RE = /\b(probability|likelihood|chances?) of (being )?(hired|getting (the|an) offer|success)|\bhiring (probability|chance|likelihood)|\b(you|candidate) (seem|seems|sound|sounds|appear|appears) (nervous|anxious|confident|insecure|shy|arrogant)|\bpersonality\b|\btone of voice\b/i;

export function judgementViolations(texts: string[]): string[] {
  return texts.filter((t) => JUDGEMENT_RE.test(t)).map((t) => `feedback must not judge personality or predict hiring: "${t.slice(0, 80)}"`);
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function turnAverage(rubric: RubricScore[]): number | null {
  const valid = rubric.filter((r) => isValidScore(r.score));
  if (!valid.length) return null;
  return round1(valid.reduce((s, r) => s + r.score, 0) / valid.length);
}

export interface RubricAverages {
  dimensions: Record<RubricDimension, { average: number | null; count: number }>;
  overall: number | null;
  evaluatedCount: number;
}

/** Per-dimension averages across rubrics (one per answered question); overall = mean of dimension averages. */
export function averageRubric(rubrics: RubricScore[][]): RubricAverages {
  const sums = Object.fromEntries(RUBRIC_DIMENSIONS.map((d) => [d, { sum: 0, count: 0 }])) as Record<RubricDimension, { sum: number; count: number }>;
  let evaluatedCount = 0;
  for (const rubric of rubrics) {
    let any = false;
    for (const r of rubric) {
      if (!(r.dimension in sums) || !isValidScore(r.score)) continue;
      sums[r.dimension as RubricDimension].sum += r.score;
      sums[r.dimension as RubricDimension].count++;
      any = true;
    }
    if (any) evaluatedCount++;
  }
  const dimensions = Object.fromEntries(RUBRIC_DIMENSIONS.map((d) => [d, { average: sums[d].count ? round1(sums[d].sum / sums[d].count) : null, count: sums[d].count }])) as RubricAverages["dimensions"];
  const raw = RUBRIC_DIMENSIONS.filter((d) => sums[d].count).map((d) => sums[d].sum / sums[d].count);
  return { dimensions, overall: raw.length ? round1(raw.reduce((a, b) => a + b, 0) / raw.length) : null, evaluatedCount };
}

/** The latest attempt per question index. */
export function latestAttempts<T extends { idx: number; attempt: number }>(turns: T[]): T[] {
  const best = new Map<number, T>();
  for (const t of turns) {
    const cur = best.get(t.idx);
    if (!cur || t.attempt > cur.attempt) best.set(t.idx, t);
  }
  return [...best.values()].sort((a, b) => a.idx - b.idx);
}

/** Deterministic fallback for top improvements: improvements from the lowest-scoring dimensions first. */
export function deterministicImprovements(rubrics: RubricScore[][], limit = 5): { dimension: RubricDimension; text: string }[] {
  const avg = averageRubric(rubrics);
  const dims = RUBRIC_DIMENSIONS.filter((d) => avg.dimensions[d].average !== null).sort((a, b) => avg.dimensions[a].average! - avg.dimensions[b].average!);
  const out: { dimension: RubricDimension; text: string }[] = [];
  const seen = new Set<string>();
  for (const d of dims) {
    const items = rubrics
      .flat()
      .filter((r) => r.dimension === d && isValidScore(r.score) && r.improvement?.trim())
      .sort((a, b) => a.score - b.score);
    for (const it of items) {
      const k = it.improvement.trim().toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ dimension: d, text: it.improvement.trim() });
      break;
    }
    if (out.length >= limit) break;
  }
  return out;
}

/** Normalised form for repeat-question detection. */
export function normalizeQuestion(q: string): string {
  return q
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isRepeatQuestion(q: string, previous: string[]): boolean {
  const n = normalizeQuestion(q);
  return previous.some((p) => normalizeQuestion(p) === n);
}
