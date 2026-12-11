/**
 * Deterministic TEST FIXTURES for the "growth" area. Used only when CAREEROS_FIXTURE_AI=1 in test/e2e runs.
 * Output is clearly labelled as fixture data in the UI and must never be presented as real AI output.
 * Each handler receives the `fixtureInput` passed to runStructured()/runText() and returns schema-valid output.
 * Handlers reference ONLY aliases present in their input.
 */
import type { FixtureHandlers } from "./types";

interface PlanInput {
  skills: { alias: string; term: string; gapType: string }[];
}
interface ChatInput {
  question: string;
  evidenceAliases: string[];
  storyAliases: string[];
  jobAlias: string | null;
  requirementAliases: string[];
  feedbackAliases: string[];
  sourceAliases: string[];
}

type Payload = { claim: string | null; title: string | null; situation: string | null; task: string | null; action: string | null; result: string | null; note: string | null; skillNames: string[]; rationale: string | null };
const nullPayload: Payload = { claim: null, title: null, situation: null, task: null, action: null, result: null, note: null, skillNames: [], rationale: null };

export const handlers: FixtureHandlers = {
  learning_plan: (input: PlanInput) => ({
    skills: (input.skills ?? []).map((s) => ({
      skillAlias: s.alias,
      lessons: [{ title: `TEST FIXTURE — ${s.term} fundamentals`, summary: `Fixture lesson summary for ${s.term}.`, keyPoints: [`Core concept of ${s.term}`, `Common pitfalls in ${s.term}`] }],
      exercises: [
        s.gapType === "documentation_gap"
          ? { title: `Document real ${s.term} work`, instructions: `Fixture: write down a real past situation where you used ${s.term}; only if it actually happened.`, deliverable: "Draft evidence note for review" }
          : { title: `Build a small ${s.term} project`, instructions: `Fixture exercise for ${s.term}.`, deliverable: "A short write-up of what you built" },
      ],
      quiz: [
        { question: `Fixture question about ${s.term}?`, options: ["Option A", "Option B", "Option C"], answerIndex: 1, explanation: "Fixture explanation." },
        { question: `Second fixture question about ${s.term}?`, options: ["True", "False"], answerIndex: 0, explanation: "Fixture explanation." },
      ],
      roadmap: [
        { title: `Learn ${s.term} basics`, description: "Fixture milestone.", durationWeeks: 2 },
        { title: `Apply ${s.term} in practice`, description: "Fixture milestone.", durationWeeks: 3 },
      ],
    })),
    unknowns: [],
  }),

  career_chat: (input: ChatInput) => {
    const citations: { type: string; alias: string }[] = [];
    if (input.evidenceAliases?.[0]) citations.push({ type: "evidence", alias: input.evidenceAliases[0] });
    if (input.storyAliases?.[0]) citations.push({ type: "story", alias: input.storyAliases[0] });
    if (input.jobAlias) citations.push({ type: "job", alias: input.jobAlias });
    if (input.requirementAliases?.[0]) citations.push({ type: "requirement", alias: input.requirementAliases[0] });
    if (input.feedbackAliases?.[0]) citations.push({ type: "feedback", alias: input.feedbackAliases[0] });
    if (input.sourceAliases?.[0]) citations.push({ type: "source", alias: input.sourceAliases[0] });
    const q = String(input.question ?? "");
    const proposed_updates: { type: string; payload: Payload }[] = [];
    if (/\b(i|we) (led|built|launched|reduced|increased|improved|shipped|delivered|managed)\b/i.test(q)) {
      proposed_updates.push({ type: "evidence_draft", payload: { ...nullPayload, claim: q.slice(0, 300), rationale: "Fixture: the user described an achievement." } });
    }
    if (/\bprefer\b/i.test(q)) proposed_updates.push({ type: "preference_note", payload: { ...nullPayload, note: q.slice(0, 300) } });
    return {
      answer: `TEST FIXTURE answer. You asked: "${q.slice(0, 200)}". ${citations.length ? `Based on ${citations.map((c) => c.alias).join(", ")}.` : "No approved facts were available to cite."}`,
      citations,
      proposed_updates,
    };
  },
};
