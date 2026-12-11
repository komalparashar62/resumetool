import { route, body, query } from "@/lib/api";
import { createOffer, listOffers } from "@/lib/services/offers";
import { OfferCreateBody } from "@/lib/services/tracker/schemas";

export const GET = route(async ({ user, req }) => ({ offers: listOffers(user.id, { jobId: query(req).get("jobId") }) }));

export const POST = route(async ({ user, req }) => {
  const input = await body(req, OfferCreateBody);
  return { offer: createOffer(user.id, input) };
});
