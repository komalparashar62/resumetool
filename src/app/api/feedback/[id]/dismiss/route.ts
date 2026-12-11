import { route, body, z } from "@/lib/api";
import { dismissSuggestion } from "@/lib/services/feedback";

const D = z.object({ suggestionIndex: z.number().int().min(0) });
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, D);
  return { feedback: dismissSuggestion(user.id, params.id, input.suggestionIndex) };
});
