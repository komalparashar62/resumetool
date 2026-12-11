import { route, body, z } from "@/lib/api";
import { recordSent } from "@/lib/services/outreach";
import { SENT_CHANNELS } from "@/lib/outreach/checks";

const Sent = z.object({ channel: z.enum(SENT_CHANNELS), sentAt: z.string().max(40).nullable().optional(), note: z.string().max(1000).nullable().optional() });

/** Manually record that YOU sent this version (CareerOS never sends messages). */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Sent);
  return recordSent(user.id, params.id, input);
});
