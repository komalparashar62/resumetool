/**
 * Pure, reproducible skill-gap aggregation (FR-25).
 *
 * Inputs: the selected saved jobs, their (non-excluded) requirement classifications from the current JD version,
 * and the matches from each job's latest analysis.
 * - Terms are deduplicated PER JOB by normalizeTerm (so one job counts at most once per term; mandatory wins).
 * - frequency = number of analysed jobs requiring the term; denominator = number of analysed jobs in the sample.
 * - Per job, the term is classified from that job's latest analysis:
 *     covered            match state "supported"
 *     documentation_gap  state "partial" or gapType "missing_documentation" (you may have it but evidence is thin)
 *     skill_gap          gapType "missing_skill" or no supporting evidence (none / unknown / contradicted)
 *     not_assessed       no match row for the requirement in the latest analysis
 * - Learning priority score = Σ over gap jobs of (priority weight × target-role boost),
 *   with weight mandatory 3, preferred 1, unclear 1 and boost 1.5 when the job title matches a target role.
 *   For a uniform sample this is exactly frequency × priority weight × boost.
 */
import { normalizeTerm } from "../scoring/keywords";

export const PRIORITY_WEIGHT = { mandatory: 3, preferred: 1, unclear: 1 } as const;
export const TARGET_ROLE_BOOST = 1.5;
export const DEFAULT_GAP_CATEGORIES = ["skill", "tool", "domain", "qualification", "language", "soft_skill", "licence", "experience"];

export type GapState = "covered" | "documentation_gap" | "skill_gap" | "not_assessed";

export interface AggJob {
  id: string;
  title: string;
  companyName: string | null;
  hasAnalysis: boolean;
}
export interface AggRequirement {
  id: string;
  jobId: string;
  term: string;
  normalizedTerm: string | null;
  category: string;
  mandatoryState: string; // mandatory | preferred | unclear
  excluded: boolean;
}
export interface AggMatch {
  requirementId: string;
  state: string; // supported | partial | none | unknown | contradicted
  gapType: string | null;
  evidenceIds: string[];
}

export interface AggregateOptions {
  categories?: string[] | null; // null/empty = all categories
  mandatory?: "all" | "mandatory" | "preferred";
  targetRoles?: string[];
}

export interface TermJobEntry {
  jobId: string;
  jobTitle: string;
  companyName: string | null;
  mandatoryState: string;
  state: GapState;
  targetRole: boolean;
}

export interface TermAggregate {
  key: string;
  term: string; // display form (most common original spelling)
  categories: string[];
  frequency: number; // jobs requiring the term
  sampleSize: number; // denominator
  frequencyPct: number; // 0..100, one decimal
  mandatory: number;
  preferred: number;
  unclear: number;
  covered: number;
  documentationGap: number;
  skillGap: number;
  notAssessed: number;
  gapType: GapState; // dominant classification
  score: number; // learning priority score (two decimals)
  jobs: TermJobEntry[];
}

export interface AggregateResult {
  sample: { selectedJobs: number; analysedJobs: number; excluded: { jobId: string; title: string; reason: string }[] };
  terms: TermAggregate[];
  totals: { terms: number; skillGapTerms: number; documentationGapTerms: number; coveredTerms: number; notAssessedTerms: number };
  method: string;
}

const STATE_RANK: Record<GapState, number> = { covered: 3, documentation_gap: 2, skill_gap: 1, not_assessed: 0 };

export function classifyMatch(m: AggMatch | undefined): GapState {
  if (!m) return "not_assessed";
  if (m.state === "supported") return "covered";
  if (m.gapType === "missing_documentation" || m.state === "partial") return "documentation_gap";
  return "skill_gap";
}

export function isTargetRole(jobTitle: string, targetRoles: string[]): boolean {
  const t = normalizeTerm(jobTitle);
  return targetRoles.some((r) => {
    const n = normalizeTerm(r);
    return !!n && (t.includes(n) || n.includes(t));
  });
}

function round(n: number, d: number) {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

export function aggregateSkillGaps(jobs: AggJob[], requirements: AggRequirement[], matches: AggMatch[], opts: AggregateOptions = {}): AggregateResult {
  const categories = opts.categories?.length ? new Set(opts.categories) : null;
  const mandatoryFilter = opts.mandatory ?? "all";
  const targetRoles = opts.targetRoles ?? [];
  const excluded = jobs.filter((j) => !j.hasAnalysis).map((j) => ({ jobId: j.id, title: j.title, reason: "No JD analysis yet — run the analysis to include this job." }));
  const sample = jobs.filter((j) => j.hasAnalysis).sort((a, b) => a.id.localeCompare(b.id));
  const sampleIds = new Set(sample.map((j) => j.id));
  const matchByReq = new Map(matches.map((m) => [m.requirementId, m]));

  // Per job, per normalised term: keep strongest mandatory state and best match state.
  type PerJob = { mandatoryState: string; state: GapState; spellings: string[]; categories: Set<string> };
  const perJob = new Map<string, Map<string, PerJob>>();
  for (const r of [...requirements].sort((a, b) => a.id.localeCompare(b.id))) {
    if (r.excluded || !sampleIds.has(r.jobId)) continue;
    if (categories && !categories.has(r.category)) continue;
    const key = normalizeTerm(r.normalizedTerm || r.term);
    if (!key) continue;
    const jm = perJob.get(r.jobId) ?? new Map<string, PerJob>();
    perJob.set(r.jobId, jm);
    const state = classifyMatch(matchByReq.get(r.id));
    const cur = jm.get(key);
    if (!cur) {
      jm.set(key, { mandatoryState: r.mandatoryState, state, spellings: [r.term], categories: new Set([r.category]) });
    } else {
      if (r.mandatoryState === "mandatory" || (cur.mandatoryState === "unclear" && r.mandatoryState === "preferred")) cur.mandatoryState = r.mandatoryState;
      if (STATE_RANK[state] > STATE_RANK[cur.state]) cur.state = state;
      cur.spellings.push(r.term);
      cur.categories.add(r.category);
    }
  }

  const byTerm = new Map<string, TermJobEntry[]>();
  const spellings = new Map<string, string[]>();
  const cats = new Map<string, Set<string>>();
  for (const j of sample) {
    const jm = perJob.get(j.id);
    if (!jm) continue;
    const tr = isTargetRole(j.title, targetRoles);
    for (const [key, v] of jm) {
      if (mandatoryFilter === "mandatory" && v.mandatoryState !== "mandatory") continue;
      if (mandatoryFilter === "preferred" && v.mandatoryState === "mandatory") continue;
      const list = byTerm.get(key) ?? [];
      list.push({ jobId: j.id, jobTitle: j.title, companyName: j.companyName, mandatoryState: v.mandatoryState, state: v.state, targetRole: tr });
      byTerm.set(key, list);
      spellings.set(key, [...(spellings.get(key) ?? []), ...v.spellings]);
      const cs = cats.get(key) ?? new Set<string>();
      v.categories.forEach((c) => cs.add(c));
      cats.set(key, cs);
    }
  }

  const n = sample.length;
  const terms: TermAggregate[] = [...byTerm.entries()].map(([key, entries]) => {
    const count = (s: GapState) => entries.filter((e) => e.state === s).length;
    const covered = count("covered");
    const documentationGap = count("documentation_gap");
    const skillGap = count("skill_gap");
    const notAssessed = count("not_assessed");
    let gapType: GapState = "not_assessed";
    if (skillGap > 0 && skillGap >= documentationGap) gapType = "skill_gap";
    else if (documentationGap > 0) gapType = "documentation_gap";
    else if (covered > 0) gapType = "covered";
    const score = entries
      .filter((e) => e.state === "skill_gap" || e.state === "documentation_gap")
      .reduce((s, e) => s + (PRIORITY_WEIGHT[e.mandatoryState as keyof typeof PRIORITY_WEIGHT] ?? 1) * (e.targetRole ? TARGET_ROLE_BOOST : 1), 0);
    const sp = spellings.get(key)!;
    const freqSpelling = [...new Set(sp)].sort((a, b) => sp.filter((x) => x === b).length - sp.filter((x) => x === a).length || a.localeCompare(b))[0];
    return {
      key,
      term: freqSpelling,
      categories: [...(cats.get(key) ?? [])].sort(),
      frequency: entries.length,
      sampleSize: n,
      frequencyPct: n ? round((100 * entries.length) / n, 1) : 0,
      mandatory: entries.filter((e) => e.mandatoryState === "mandatory").length,
      preferred: entries.filter((e) => e.mandatoryState === "preferred").length,
      unclear: entries.filter((e) => e.mandatoryState !== "mandatory" && e.mandatoryState !== "preferred").length,
      covered,
      documentationGap,
      skillGap,
      notAssessed,
      gapType,
      score: round(score, 2),
      jobs: entries,
    };
  });
  terms.sort((a, b) => b.score - a.score || b.frequency - a.frequency || a.key.localeCompare(b.key));
  return {
    sample: { selectedJobs: jobs.length, analysedJobs: n, excluded },
    terms,
    totals: {
      terms: terms.length,
      skillGapTerms: terms.filter((t) => t.gapType === "skill_gap").length,
      documentationGapTerms: terms.filter((t) => t.gapType === "documentation_gap").length,
      coveredTerms: terms.filter((t) => t.gapType === "covered").length,
      notAssessedTerms: terms.filter((t) => t.gapType === "not_assessed").length,
    },
    method: `Frequency = analysed jobs requiring the term ÷ ${n} analysed job${n === 1 ? "" : "s"} (deduplicated per job). Priority score = Σ over jobs where it is a gap of weight (mandatory ${PRIORITY_WEIGHT.mandatory}, preferred/unclear ${PRIORITY_WEIGHT.preferred}) × ${TARGET_ROLE_BOOST} if the job title matches a target role.`,
  };
}
