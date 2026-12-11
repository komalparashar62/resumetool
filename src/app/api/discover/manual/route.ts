import { route, body } from "@/lib/api";
import { ManualAddSchema } from "@/lib/discover/schemas";
import { addManual } from "@/lib/services/discover";

/** Manually add an opportunity from a pasted link and/or description. */
export const POST = route(async ({ user, req }) => {
  const input = await body(req, ManualAddSchema);
  return addManual(user.id, input);
});
