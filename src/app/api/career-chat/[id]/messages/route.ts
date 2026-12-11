import { route, body, z } from "@/lib/api";
import { sendMessage } from "@/lib/services/chat";

const Body = z.object({ content: z.string().min(1).max(8000) });

/** Ask the assistant. Context: approved profile, the thread's saved job (if any), interview feedback, research sources. */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const { content } = await body(req, Body);
  return sendMessage(user.id, params.id, content);
});
