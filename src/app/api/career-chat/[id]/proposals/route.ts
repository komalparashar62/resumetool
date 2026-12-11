import { route, body } from "@/lib/api";
import { decideProposal, ProposalDecisionSchema } from "@/lib/services/chat";

/** Explicit consent for a proposed update. Accepting creates a DRAFT only; approved facts are never modified. */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, ProposalDecisionSchema);
  return decideProposal(user.id, params.id, input);
});
