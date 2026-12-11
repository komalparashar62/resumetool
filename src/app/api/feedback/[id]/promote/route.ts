import { route, body, z } from "@/lib/api";
import { promoteSuggestion, SUGGESTION_KINDS } from "@/lib/services/feedback";

const P = z.object({ kind: z.enum(SUGGESTION_KINDS), text: z.string().max(5000).nullable().optional(), suggestionIndex: z.number().int().min(0).nullable().optional() });

/** Explicitly create a DRAFT evidence item, DRAFT story or a prep task. */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, P);
  return promoteSuggestion(user.id, params.id, input);
});
