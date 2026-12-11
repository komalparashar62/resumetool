import { route, body } from "@/lib/api";
import { deleteOffer, getOffer, updateOffer } from "@/lib/services/offers";
import { OfferPatchBody } from "@/lib/services/tracker/schemas";

export const GET = route<{ id: string }>(async ({ user, params }) => ({ offer: getOffer(user.id, params.id) }));

export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, OfferPatchBody);
  return { offer: updateOffer(user.id, params.id, input) };
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => deleteOffer(user.id, params.id));
