import { route, body } from "@/lib/api";
import { generateNegotiation, listNegotiations, NOT_LEGAL_ADVICE } from "@/lib/services/offers";
import { NegotiationBody } from "@/lib/services/tracker/schemas";

export const GET = route<{ id: string }>(async ({ user, params }) => ({ artifacts: listNegotiations(user.id, params.id), disclaimer: NOT_LEGAL_ADVICE }));

/** Generate a negotiation plan (AI). Returns 424 provider_not_configured when no AI provider is set up. */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, NegotiationBody);
  return { artifact: await generateNegotiation(user.id, params.id, input), disclaimer: NOT_LEGAL_ADVICE };
});
