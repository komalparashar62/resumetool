import { route, body } from "@/lib/api";
import { computeComparison } from "@/lib/services/offers";
import { CompareBody } from "@/lib/services/tracker/schemas";

/** Compare offers without saving (normalised cash, FX with dated/manual rates, weighted scores). */
export const POST = route(async ({ user, req }) => {
  const input = await body(req, CompareBody);
  return computeComparison(user.id, input);
});
