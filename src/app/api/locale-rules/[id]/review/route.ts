import { route, body, z } from "@/lib/api";
import { markLocaleRuleReviewed } from "@/lib/services/resume";

const Input = z.object({ reviewedAt: z.string().max(40).nullable().optional() });
/** Mark a locale profile as reviewed by the user (system defaults are copied to a user version first). */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Input);
  return { rule: markLocaleRuleReviewed(user.id, params.id, input.reviewedAt ?? null) };
});
