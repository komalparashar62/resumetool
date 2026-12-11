import { route, body, z } from "@/lib/api";
import { previewInterviewEvent, pushInterviewEvent } from "@/lib/services/integrations/google";

const Body = z.object({ interviewId: z.string().min(1), timeZone: z.string().trim().max(64).nullable().optional(), confirm: z.boolean().default(false) });

/** Preview (confirm=false) or create/update (confirm=true, after the user reviewed the preview) a Calendar event for an interview. */
export const POST = route(async ({ user, req }) => {
  const input = await body(req, Body);
  if (!input.confirm) return { preview: previewInterviewEvent(user.id, input.interviewId, input.timeZone) };
  return { created: await pushInterviewEvent(user.id, input.interviewId, { timeZone: input.timeZone }) };
});
