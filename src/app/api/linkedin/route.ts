import { route, body, z } from "@/lib/api";
import { createManualLinkedIn, generateLinkedIn, listLinkedIn } from "@/lib/services/linkedin";

export const GET = route(async ({ user }) => ({ versions: listLinkedIn(user.id) }));

const Gen = z.object({ mode: z.enum(["ai", "manual"]).default("ai"), targetRole: z.string().max(200).nullable().optional(), tone: z.string().max(50).nullable().optional(), headlineCount: z.number().int().min(2).max(5).nullable().optional() });

/** Generate LinkedIn drafts from approved evidence (or a manual draft from approved profile data). Nothing is posted. */
export const POST = route(async ({ user, req }) => {
  const input = await body(req, Gen);
  return input.mode === "manual" ? createManualLinkedIn(user.id, input) : generateLinkedIn(user.id, input);
});
