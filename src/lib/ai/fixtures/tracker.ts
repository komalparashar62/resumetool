/**
 * Deterministic TEST FIXTURES for the "tracker" area. Used only when CAREEROS_FIXTURE_AI=1 in test/e2e runs.
 * Output is clearly labelled as fixture data in the UI and must never be presented as real AI output.
 * Each handler receives the `fixtureInput` passed to runStructured()/runText() and returns schema-valid output.
 */
import type { FixtureHandlers } from "./types";

export const handlers: FixtureHandlers = {
  negotiation_strategy: (input: { offerLabel: string; company: string | null; evidenceAliases: string[]; hasMarketNotes: boolean; contractExcerpt: string | null }) => {
    const firstSentence = input.contractExcerpt ? input.contractExcerpt.split(/(?<=[.;])\s/)[0].trim() : null;
    return {
      strategy: {
        summary: `Fixture strategy for ${input.offerLabel}${input.company ? ` at ${input.company}` : ""}: confirm the full package in writing before discussing adjustments.`,
        priorities: ["Clarify guaranteed versus variable pay", "Confirm the decision deadline"],
        tradeoffs: ["Flexibility on start date in exchange for a review of base pay"],
      },
      talkingPoints: input.evidenceAliases.length ? [{ text: "Reference a relevant approved achievement when discussing scope.", evidence: input.evidenceAliases.slice(0, 1) }] : [],
      draftMessage: `Thank you for the offer for ${input.offerLabel}. Before deciding, I would like to clarify a few points about the package.`,
      questionsToClarify: ["Is the bonus guaranteed in the first year?", "How is equity valued and when does vesting start?"],
      clausesToConfirm: firstSentence ? [{ clause: "Contract clause flagged by fixture", quote: firstSentence, concern: "Confirm the meaning with a qualified professional." }] : [],
      assumptions: ["Offer terms are as entered by the user."],
      unknowns: input.hasMarketNotes ? [] : ["Market data was not provided."],
    };
  },
};
