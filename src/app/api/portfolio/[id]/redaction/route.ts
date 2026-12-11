import { route, body, z } from "@/lib/api";
import { approveRedaction, setSensitiveTerms } from "@/lib/services/portfolio";

const Terms = z.object({ sensitiveTerms: z.array(z.string().max(100)).max(200) });
/** Update sensitive terms (resets approval). */
export const PUT = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Terms);
  return setSensitiveTerms(user.id, params.id, input.sensitiveTerms);
});

const Approve = z.object({ approved: z.boolean() });
/** Approve (or withdraw approval of) the redacted version. Export is blocked until approved. */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Approve);
  return approveRedaction(user.id, params.id, input.approved);
});
