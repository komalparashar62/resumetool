/**
 * Deterministic TEST FIXTURES for the "research" area. Used only when CAREEROS_FIXTURE_AI=1 in test/e2e runs.
 * Output is clearly labelled as fixture data in the UI and must never be presented as real AI output.
 * Each handler receives the `fixtureInput` passed to runStructured()/runText() and returns schema-valid output.
 * Handlers reference ONLY aliases passed in fixtureInput and never echo retrieved source text.
 */
import type { FixtureHandlers } from "./types";

type Src = { alias: string; kind: string; origin: string };

export const handlers: FixtureHandlers = {
  company_research: (input: { company: string | null; domain: string | null; sections: string[]; sources: Src[] }) => {
    const s = input.sources.map((x) => x.alias);
    const pick = (i: number) => (s.length ? [s[Math.min(i, s.length - 1)]] : []);
    const findings = [
      { ref: "F1", section: "overview", claim: `TEST FIXTURE: overview of ${input.company ?? "the employer"}`, sources: pick(0), type: "fact", confidence: "high", event_date: null },
      { ref: "F2", section: "products", claim: "TEST FIXTURE: main product line", sources: pick(1), type: "fact", confidence: "medium", event_date: null },
      { ref: "F3", section: "recent_developments", claim: "TEST FIXTURE: recent announcement", sources: pick(1), type: "fact", confidence: "medium", event_date: "2026-06-01" },
      { ref: "F4", section: "hiring_process", claim: "TEST FIXTURE: hiring process includes a product case round", sources: pick(0), type: "fact", confidence: "low", event_date: null },
      { ref: "F5", section: "leadership", claim: "TEST FIXTURE: leadership details not confirmed", sources: [], type: "fact", confidence: "high", event_date: null },
      // No credible source: must be reported as unknown, never estimated.
      { ref: "F6", section: "compensation", claim: "TEST FIXTURE: unsupported salary claim", sources: [], type: "estimate", confidence: "medium", event_date: null },
      { ref: "F7", section: "international_hiring", claim: "TEST FIXTURE: unsupported sponsorship claim", sources: [], type: "fact", confidence: "medium", event_date: null },
    ];
    const review = input.sources.find((x) => x.kind === "review" || x.kind === "forum");
    if (review) findings.push({ ref: "F8", section: "workplace", claim: "TEST FIXTURE: employee review comment", sources: [review.alias], type: "fact", confidence: "high", event_date: null });
    return {
      findings,
      unknowns: ["TEST FIXTURE: financial details not public"],
      conflicts: s.length > 1 ? [{ description: "TEST FIXTURE: sources disagree on founding year", refs: ["F1", "F2"] }] : [],
      entity_note: input.domain ? null : "TEST FIXTURE: official domain not confirmed",
    };
  },

  interview_prep: (input: { mode: "full" | "company_only"; jobTitle: string; company: string | null; evidenceAliases: string[]; storyAliases: string[]; findingAliases: string[]; gaps: string[]; feedbackQuestions: string[]; hasResearch: boolean }) => {
    const ev = input.evidenceAliases.slice(0, 1);
    const st = input.storyAliases.slice(0, 1);
    const company = {
      round: "Hiring manager",
      category: "company_specific",
      question: `TEST FIXTURE: How would you improve ${input.company ?? "the company"}'s main product?`,
      intent: "Tests product sense applied to the employer",
      evidence: [],
      stories: [],
      findings: input.findingAliases.slice(0, 1),
      answer_outline: "State assumptions, users, problems, solutions, metrics (hypothetical).",
      followups: ["How would you measure success?"],
      rubric: ["Structured", "User-centred", "Explicit assumptions"],
      gaps: [],
      is_hypothetical: true,
    };
    if (input.mode === "company_only") {
      return { rounds: [], questions: [company, { ...company, question: "TEST FIXTURE: What risks do you see in the company's recent developments?", followups: [] }], extras: { introduction: null, motivation_role: null, motivation_company: null, job_change_guidance: null, questions_for_recruiter: [], questions_for_hiring_manager: [], compensation_prep: null, evidence: [] }, unknowns: [] };
    }
    const questions = [
      { round: "Recruiter screen", category: "behavioural", question: "TEST FIXTURE: Tell me about a product you shipped.", intent: "Ownership and delivery", evidence: ev, stories: st, findings: [], answer_outline: "Use the cited example only: situation, your actions, verified result.", followups: ["What would you do differently?"], rubric: ["Specific", "Clear personal contribution"], gaps: [], is_hypothetical: false },
      { round: "Hiring manager", category: "leadership", question: "TEST FIXTURE: Describe a time you led without authority.", intent: "Influence", evidence: [], stories: [], findings: [], answer_outline: "TEST FIXTURE outline that must be withheld without evidence", followups: [], rubric: ["Influence"], gaps: [], is_hypothetical: false },
      { round: "Hiring manager", category: "product_strategy", question: "TEST FIXTURE: How would you prioritise a roadmap with limited resources?", intent: "Prioritisation reasoning", evidence: [], stories: [], findings: [], answer_outline: "Framework, trade-offs, stakeholders (hypothetical case).", followups: ["Which framework and why?"], rubric: ["Trade-offs explicit"], gaps: input.gaps.slice(0, 1), is_hypothetical: true },
      company,
      ...input.feedbackQuestions.slice(0, 1).map((q) => ({ round: null, category: "hr", question: q, intent: "Previously asked", evidence: ev, stories: [], findings: [], answer_outline: ev.length ? "Use the cited evidence." : null, followups: [], rubric: [], gaps: [], is_hypothetical: false })),
    ];
    return {
      rounds: [
        { name: "Recruiter screen", type: "recruiter_screen", findings: [] },
        { name: "Hiring manager", type: "hiring_manager", findings: input.findingAliases.slice(0, 1) },
      ],
      questions,
      extras: {
        introduction: "TEST FIXTURE: two-minute introduction built from approved evidence.",
        motivation_role: "TEST FIXTURE: motivation for the role.",
        motivation_company: input.hasResearch ? "TEST FIXTURE: motivation grounded in research." : null,
        job_change_guidance: "TEST FIXTURE: be honest and forward-looking.",
        questions_for_recruiter: ["TEST FIXTURE: What are the next steps?"],
        questions_for_hiring_manager: ["TEST FIXTURE: What does success look like in 6 months?"],
        compensation_prep: "TEST FIXTURE: research the range from credible sources; do not name a number first unless prepared.",
        evidence: ev,
      },
      unknowns: input.hasResearch ? [] : ["TEST FIXTURE: company research unavailable"],
    };
  },

  country_research: (input: { country: string; sections: string[]; sources: Src[] }) => {
    const s = input.sources.map((x) => x.alias);
    const first = s.slice(0, 1);
    return {
      findings: [
        { ref: "F1", section: "job_market", claim: `TEST FIXTURE: job market summary for ${input.country}`, sources: first, type: "estimate", confidence: "medium", event_date: null, jurisdiction: null },
        { ref: "F2", section: "visa", claim: "TEST FIXTURE: skilled worker pathway exists (official requirements apply)", sources: first, type: "fact", confidence: "medium", event_date: "2026-01-01", jurisdiction: null },
        { ref: "F3", section: "visa", claim: "TEST FIXTURE: you are eligible for this visa", sources: first, type: "fact", confidence: "high", event_date: null, jurisdiction: null },
        { ref: "F4", section: "taxes", claim: "TEST FIXTURE: unsupported tax figure", sources: [], type: "estimate", confidence: "low", event_date: null, jurisdiction: null },
        { ref: "F5", section: "cost_of_living", claim: "TEST FIXTURE: cost of living varies by city", sources: s.slice(1, 2), type: "estimate", confidence: "low", event_date: null, jurisdiction: "Capital region" },
      ],
      unknowns: ["TEST FIXTURE: air quality data not found"],
      conflicts: [],
    };
  },

  product_teardown: (input: { product: string; company: string | null; sections: string[]; sourceAliases: string[] }) => ({
    sections: input.sections.map((key) => {
      const observed = ["target_users", "user_journeys", "business_model", "competitor_comparison"].includes(key);
      return {
        key,
        content: `TEST FIXTURE: ${key.replace(/_/g, " ")} for ${input.product}`,
        sources: observed ? input.sourceAliases.slice(0, 1) : [],
        // Deliberately mislabels proposals and pain points as observed to exercise deterministic enforcement.
        is_hypothetical: false,
      };
    }),
    assumptions: ["TEST FIXTURE: assumes public pricing is current"],
    unknowns: ["TEST FIXTURE: internal metrics are not public"],
  }),

  teardown_section: (input: { key: string; product: string | null; sourceAliases: string[]; alwaysHypothetical: boolean }) => ({
    content: `TEST FIXTURE: regenerated ${input.key.replace(/_/g, " ")} for ${input.product ?? "the product"}`,
    sources: input.alwaysHypothetical ? [] : input.sourceAliases.slice(0, 1),
    is_hypothetical: input.alwaysHypothetical,
  }),
};
