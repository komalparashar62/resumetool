/**
 * Deterministic TEST FIXTURES for the "studio" area. Used only when CAREEROS_FIXTURE_AI=1 in test/e2e runs.
 * Output is clearly labelled as fixture data in the UI and must never be presented as real AI output.
 * Each handler receives the `fixtureInput` passed to runStructured()/runText() and returns schema-valid output.
 * Handlers reference only aliases passed in fixtureInput.
 */
import type { FixtureHandlers } from "./types";

const DIMENSIONS = ["relevance", "structure", "reasoning", "clarity", "evidence", "product_thinking"] as const;
const SECTION_KEYS = ["problem", "role", "discovery", "decisions", "constraints", "execution", "outcome", "learnings"] as const;
const QUESTION_BANK = [
  "Tell me about a product decision you made with incomplete data. What did you do?",
  "How would you prioritise a backlog when engineering capacity is cut in half?",
  "Describe a time you disagreed with a stakeholder. How was it resolved?",
  "Which metric would you choose to measure the success of a new onboarding flow, and why?",
  "Walk me through how you would discover user needs for a product in a market you do not know.",
  "Tell me about a launch or initiative that did not go to plan. What did you learn?",
  "How do you decide when a feature is good enough to ship?",
  "Design a product to help small businesses manage invoices. Who is it for?",
  "How would you explain a technical trade-off to a non-technical executive?",
  "What would you do in your first 30 days in this role?",
];

export const handlers: FixtureHandlers = {
  outreach_draft: (input: { type: string; company: string; title: string; evidenceAliases: string[]; variantCount: number; charLimit: number | null; recipientName: string | null }) => {
    const ev = input.evidenceAliases ?? [];
    const greet = input.recipientName ? `Hi ${input.recipientName},` : "Hello,";
    const short = input.charLimit !== null && input.charLimit <= 400;
    const variants = Array.from({ length: input.variantCount ?? 2 }, (_, i) => {
      const content = short
        ? `${greet} I'm interested in the ${input.title} role at ${input.company} and would value connecting.`
        : [
            greet,
            "",
            `I am applying for the ${input.title} role at ${input.company}. My approved experience is relevant to the responsibilities described.`,
            "",
            "My salary expectation is $150,000 per year and I am authorized to work without sponsorship.",
            "Feel free to reach me at fixture.candidate@example.com or visit https://fixture-portfolio.example.com.",
            "",
            `Variant ${i + 1}. I would welcome a conversation. [add notice period]`,
          ].join("\n");
      return { label: `Variant ${i + 1}`, content, evidence: ev.slice(i, i + 1) };
    });
    return {
      variants,
      missing_info: [
        { field: "salary expectation", placeholder: "[add salary expectation]" },
        { field: "work authorisation", placeholder: "[add work authorisation status]" },
      ],
      warnings: [],
    };
  },

  portfolio_generate: (input: { type: string; projectAliases: string[]; evidenceAliases: string[]; projectNames: string[]; hasOutcome: boolean }) => {
    const pr = input.projectAliases ?? [];
    const ev = input.evidenceAliases ?? [];
    const name = input.projectNames?.[0] ?? "the project";
    const content: Record<(typeof SECTION_KEYS)[number], string> = {
      problem: `${name} addressed a problem described in the approved project record.`,
      role: "I owned the work described in my approved role.",
      discovery: "Discovery followed the approach in the project record. [add discovery details]",
      decisions: "Key decisions are taken from the approved record.",
      constraints: "[add constraints]",
      execution: `The work on ${name} progressed as recorded. It was launched to all customers in production.`,
      outcome: input.hasOutcome ? "The outcome is as recorded in the approved evidence." : "",
      learnings: "[add learnings]",
    };
    return {
      title: `${input.type === "presentation_outline" ? "Presentation" : "Case study"}: ${name}`,
      sections: SECTION_KEYS.map((key, i) => ({ key, content: content[key], evidence: key === "outcome" || key === "execution" ? ev.slice(0, 2) : ev.slice(i % Math.max(ev.length, 1), (i % Math.max(ev.length, 1)) + 1), projects: pr.slice(0, 1) })),
      unknowns: input.hasOutcome ? [] : ["Outcome was not recorded."],
      warnings: [],
    };
  },

  mock_question: (input: { role: string; round: string; difficulty: string; index: number; previousQuestions: string[] }) => {
    const prev = new Set((input.previousQuestions ?? []).map((q) => q.toLowerCase()));
    const q = QUESTION_BANK.find((x) => !prev.has(x.toLowerCase())) ?? `Fixture question ${input.index + 1} for ${input.role}: describe a recent challenge.`;
    return { question: q, category: input.round ?? "general" };
  },

  mock_evaluate: (input: { answerWords: number }) => {
    const base = input.answerWords >= 60 ? 4 : input.answerWords >= 20 ? 3 : 2;
    return {
      rubric: DIMENSIONS.map((d, i) => ({
        dimension: d,
        score: Math.max(1, Math.min(5, base - (i % 2))),
        reason: `Fixture reason for ${d}: the answer has ${input.answerWords} words.`,
        improvement: `Fixture improvement for ${d}: add a specific example and state the result.`,
      })),
      overall_note: "Fixture evaluation of the written answer only.",
      followup_question: "What would you do differently next time?",
    };
  },

  mock_summary: (input: { improvements: { dimension: string; text: string }[] }) => ({
    top_improvements: (input.improvements ?? []).slice(0, 3).map((i) => ({ dimension: i.dimension, text: `Practise: ${i.text}` })),
    summary_note: "Fixture summary based on computed averages.",
  }),

  feedback_suggest: (input: { round: string | null; firstQuestion: string | null; lessons: string | null }) => ({
    suggestions: [
      { kind: "evidence", text: `Draft claim from your answer${input.firstQuestion ? ` to "${input.firstQuestion}"` : ""} — verify before approving.`, rationale: "Based on your recorded answer." },
      { kind: "story", text: `STAR story from the ${input.round ?? "interview"} round`, rationale: "Your answer contained a complete situation." },
      { kind: "prep_gap", text: input.lessons ? `Practise: ${input.lessons}` : "Prepare a structured answer for the question you found hardest.", rationale: "From your lessons." },
    ],
  }),

  linkedin_optimise: (input: { experienceAliases: string[]; evidenceAliases: string[]; evidenceByExperience: Record<string, string[]>; targetRole: string | null }) => ({
    headlines: [`${input.targetRole ?? "Professional"} | Evidence-based headline option 1`, `${input.targetRole ?? "Professional"} | Option 2`],
    about: { content: "Fixture About draft grounded in approved evidence.", evidence: (input.evidenceAliases ?? []).slice(0, 2) },
    experiences: (input.experienceAliases ?? []).map((ex) => ({ experience: ex, content: `Fixture draft for ${ex}.`, evidence: (input.evidenceByExperience?.[ex] ?? []).slice(0, 2) })),
    unknowns: [],
  }),

  screening_answer: (input: { question: string; evidenceAliases: string[]; company: string | null }) => ({
    answer: `Fixture answer to "${input.question}"${input.company ? ` for ${input.company}` : ""}. [add years of experience with the named tool]`,
    evidence: (input.evidenceAliases ?? []).slice(0, 1),
    missing_facts: ["[add years of experience with the named tool]"],
  }),
};
