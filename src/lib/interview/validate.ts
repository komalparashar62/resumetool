/**
 * Pure validation of AI interview-prep output (FR-14). A personalised (non-hypothetical) answer must cite
 * approved evidence or story aliases; otherwise the outline is withheld and a follow-up question for the
 * user is recorded in gaps. Company-specific questions without research are flagged.
 */
import { QUESTION_CATEGORY_KEYS } from "./categories";

export interface RawQuestion {
  round: string | null;
  category: string;
  question: string;
  intent: string | null;
  evidence: string[];
  stories: string[];
  findings: string[];
  answer_outline: string | null;
  followups: string[];
  rubric: string[];
  gaps: string[];
  is_hypothetical: boolean;
}

export interface NormalizedQuestion {
  round: string | null;
  category: string;
  question: string;
  intent: string | null;
  evidenceAliases: string[];
  storyAliases: string[];
  findingAliases: string[];
  answerOutline: string | null;
  followups: string[];
  rubric: string[];
  gaps: string[];
  isHypothetical: boolean;
  needsEvidence: boolean;
  basis: "reported" | "inferred";
}

export interface KnownAliases {
  evidence: Set<string>;
  stories: Set<string>;
  findings: Set<string>;
}

export const NEEDS_EVIDENCE_GAP = "Follow-up for you: which real example (your role, actions and verified result) fits this question? Add it as approved evidence or a STAR story — no answer is suggested until then.";
export const RESEARCH_UNAVAILABLE_GAP = "Research unavailable: this company-specific question is generic, not based on sourced company information.";

/** Errors for unknown aliases (fed back to the model via runStructured `validate`). */
export function questionAliasErrors(qs: Pick<RawQuestion, "evidence" | "stories" | "findings">[], known: KnownAliases): string[] {
  const errs: string[] = [];
  for (const q of qs) {
    for (const a of q.evidence) if (!known.evidence.has(a.trim())) errs.push(`unknown evidence id ${a}`);
    for (const a of q.stories) if (!known.stories.has(a.trim())) errs.push(`unknown story id ${a}`);
    for (const a of q.findings) if (!known.findings.has(a.trim())) errs.push(`unknown finding id ${a}`);
  }
  return errs;
}

const clean = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];

export function normalizeQuestions(qs: RawQuestion[], known: KnownAliases, opts: { hasResearch: boolean }): NormalizedQuestion[] {
  const seen = new Set<string>();
  const out: NormalizedQuestion[] = [];
  for (const q of qs) {
    const text = q.question?.trim();
    if (!text) continue;
    const key = normalizeQuestionText(text);
    if (seen.has(key)) continue;
    seen.add(key);
    const category = QUESTION_CATEGORY_KEYS.includes(q.category) ? q.category : "behavioural";
    const evidenceAliases = clean(q.evidence).filter((a) => known.evidence.has(a));
    const storyAliases = clean(q.stories).filter((a) => known.stories.has(a));
    const findingAliases = opts.hasResearch ? clean(q.findings).filter((a) => known.findings.has(a)) : [];
    const gaps = clean(q.gaps);
    let answerOutline = q.answer_outline?.trim() || null;
    let needsEvidence = false;
    if (!q.is_hypothetical && evidenceAliases.length === 0 && storyAliases.length === 0) {
      needsEvidence = true;
      answerOutline = null;
      gaps.unshift(NEEDS_EVIDENCE_GAP);
    }
    if (category === "company_specific" && !opts.hasResearch && !gaps.includes(RESEARCH_UNAVAILABLE_GAP)) gaps.push(RESEARCH_UNAVAILABLE_GAP);
    out.push({
      round: q.round?.trim() || null,
      category,
      question: text,
      intent: q.intent?.trim() || null,
      evidenceAliases,
      storyAliases,
      findingAliases,
      answerOutline,
      followups: clean(q.followups),
      rubric: clean(q.rubric),
      gaps,
      isHypothetical: !!q.is_hypothetical,
      needsEvidence,
      basis: findingAliases.length ? "reported" : "inferred",
    });
  }
  return out;
}

export function normalizeQuestionText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export interface SummaryQuestion {
  question: string;
  gaps: string[];
  storyIds: string[];
  evidenceIds: string[];
  userAnswer: string | null;
  status: string;
}

/** Deterministic, focused revision summary from the current questions and tasks. */
export function buildRevisionSummary(questions: SummaryQuestion[], tasks: { completedAt: string | null; title: string; dueDate: string | null }[], today: string) {
  const gapCounts = new Map<string, number>();
  for (const q of questions) for (const g of q.gaps) if (g !== NEEDS_EVIDENCE_GAP && g !== RESEARCH_UNAVAILABLE_GAP) gapCounts.set(g, (gapCounts.get(g) ?? 0) + 1);
  const focusGaps = [...gapCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([g]) => g);
  const storyIds = [...new Set(questions.flatMap((q) => q.storyIds))];
  const completed = tasks.filter((t) => t.completedAt).length;
  const overdue = tasks.filter((t) => !t.completedAt && t.dueDate && t.dueDate < today).map((t) => t.title);
  return {
    focusGaps,
    questionsNeedingEvidence: questions.filter((q) => q.status === "needs_evidence").length,
    questionsWithoutAnswer: questions.filter((q) => !q.userAnswer?.trim()).length,
    storyIdsToReview: storyIds,
    tasksCompleted: completed,
    tasksTotal: tasks.length,
    completionPercent: tasks.length ? Math.round((completed / tasks.length) * 100) : null,
    overdueTasks: overdue,
  };
}
