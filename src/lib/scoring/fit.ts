/**
 * Deterministic job-fit scoring (FR-07/FR-08). Never computed by the model.
 * match value: supported 1, partial 0.5, none 0, contradicted 0 (flagged), unknown excluded (reported).
 */
import type { MatchState, MandatoryState, EligibilityItem } from "../db/schema";

export interface ScoringConfig {
  weights: { mandatory: number; preferred: number; unclear: number };
  criticalMultiplier: number;
  thresholds: { strong: number; stretch: number; coverageWarning: number };
}

export const DEFAULT_CONFIG: ScoringConfig = {
  weights: { mandatory: 3, preferred: 1, unclear: 1 },
  criticalMultiplier: 1,
  thresholds: { strong: 75, stretch: 50, coverageWarning: 70 },
};

export interface ScoredRequirement {
  id: string;
  dedupKey: string;
  mandatoryState: MandatoryState;
  critical?: boolean;
  excluded?: boolean;
  state: MatchState;
}

export const MATCH_VALUE: Record<MatchState, number | null> = { supported: 1, partial: 0.5, none: 0, contradicted: 0, unknown: null };

export function requirementWeight(r: { mandatoryState: MandatoryState; critical?: boolean }, cfg: ScoringConfig = DEFAULT_CONFIG): number {
  const base = cfg.weights[r.mandatoryState] ?? cfg.weights.unclear;
  return r.critical ? base * cfg.criticalMultiplier : base;
}

export interface FitResult {
  fit: number | null; // 0..100, null = not enough evidence
  assessmentCoverage: number | null; // % of total weight that was assessable
  assessedWeight: number;
  totalWeight: number;
  earned: number;
  lowConfidence: boolean;
  counts: Record<MatchState, number>;
  contradicted: string[];
  unknown: string[];
}

/**
 * Deduplicate equivalent requirements by dedupKey, keeping the strongest requirement framing
 * (mandatory over preferred over unclear) and the best match state, so repeats don't inflate scores.
 */
export function dedupeRequirements<T extends ScoredRequirement>(reqs: T[]): T[] {
  const rank: Record<MandatoryState, number> = { mandatory: 3, unclear: 2, preferred: 1 };
  const order: Record<MatchState, number> = { supported: 4, partial: 3, contradicted: 2, none: 1, unknown: 0 };
  const byKey = new Map<string, T>();
  for (const r of reqs) {
    if (r.excluded) continue;
    const cur = byKey.get(r.dedupKey);
    if (!cur) {
      byKey.set(r.dedupKey, r);
      continue;
    }
    const better = rank[r.mandatoryState] > rank[cur.mandatoryState] || (rank[r.mandatoryState] === rank[cur.mandatoryState] && order[r.state] > order[cur.state]);
    const merged = { ...(better ? r : cur) };
    if (rank[r.mandatoryState] > rank[merged.mandatoryState]) merged.mandatoryState = r.mandatoryState;
    if (r.critical || cur.critical) merged.critical = true;
    if (order[r.state] > order[merged.state] && merged.state !== "contradicted") merged.state = r.state;
    byKey.set(r.dedupKey, merged);
  }
  return [...byKey.values()];
}

/** Job fit = 100 × Σ(weight × value) / Σ(weight of assessed); coverage = assessed weight / total weight × 100. */
export function computeFit(reqs: ScoredRequirement[], cfg: ScoringConfig = DEFAULT_CONFIG): FitResult {
  const list = dedupeRequirements(reqs);
  const counts: Record<MatchState, number> = { supported: 0, partial: 0, none: 0, unknown: 0, contradicted: 0 };
  let total = 0;
  let assessed = 0;
  let earned = 0;
  const contradicted: string[] = [];
  const unknown: string[] = [];
  for (const r of list) {
    const w = requirementWeight(r, cfg);
    total += w;
    counts[r.state]++;
    const v = MATCH_VALUE[r.state];
    if (v === null) {
      unknown.push(r.id);
      continue;
    }
    if (r.state === "contradicted") contradicted.push(r.id);
    assessed += w;
    earned += w * v;
  }
  const fit = assessed > 0 ? round1((100 * earned) / assessed) : null;
  const coverage = total > 0 ? round1((100 * assessed) / total) : null;
  return {
    fit,
    assessmentCoverage: coverage,
    assessedWeight: assessed,
    totalWeight: total,
    earned,
    lowConfidence: coverage === null || coverage < cfg.thresholds.coverageWarning,
    counts,
    contradicted,
    unknown,
  };
}

export type Recommendation = "Check eligibility before applying" | "Verify requirements" | "Strong alignment" | "Potential stretch" | "Lower alignment" | "Not enough evidence";

/**
 * FR-08 recommendation. A confirmed non-negotiable blocker always wins over a high fit score.
 * These are configurable decision aids, not hiring predictions.
 */
export function recommend(fit: FitResult, eligibility: Pick<EligibilityItem, "state" | "nonNegotiable">[], cfg: ScoringConfig = DEFAULT_CONFIG): { recommendation: Recommendation; reason: string } {
  const blockers = eligibility.filter((e) => e.nonNegotiable && e.state === "does_not_meet");
  if (blockers.length) return { recommendation: "Check eligibility before applying", reason: `${blockers.length} explicit non-negotiable condition(s) appear not to be met.` };
  const unknownHard = eligibility.filter((e) => e.nonNegotiable && e.state === "unknown");
  if (unknownHard.length) return { recommendation: "Verify requirements", reason: `${unknownHard.length} hard condition(s) are unknown (e.g. work authorisation or sponsorship). Unknown is not a rejection.` };
  if (fit.fit === null) return { recommendation: "Not enough evidence", reason: "No requirements could be assessed against approved evidence." };
  if (fit.assessmentCoverage !== null && fit.assessmentCoverage < cfg.thresholds.coverageWarning) return { recommendation: "Verify requirements", reason: `Only ${fit.assessmentCoverage}% of requirement weight could be assessed (below ${cfg.thresholds.coverageWarning}%).` };
  if (fit.fit >= cfg.thresholds.strong) return { recommendation: "Strong alignment", reason: `Job fit ${fit.fit}% is at or above ${cfg.thresholds.strong}%.` };
  if (fit.fit >= cfg.thresholds.stretch) return { recommendation: "Potential stretch", reason: `Job fit ${fit.fit}% is between ${cfg.thresholds.stretch}% and ${cfg.thresholds.strong - 1}%.` };
  return { recommendation: "Lower alignment", reason: `Job fit ${fit.fit}% is below ${cfg.thresholds.stretch}%.` };
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}
