import { route, body, z } from "@/lib/api";
import { markResumeReady } from "@/lib/services/resume";

const Input = z.object({ manualException: z.string().max(300).nullable().optional() });
/** User approval: validated → ready, or ready with a typed manual-exception label. */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Input);
  return { version: markResumeReady(user.id, params.id, input.manualException ?? null) };
});
