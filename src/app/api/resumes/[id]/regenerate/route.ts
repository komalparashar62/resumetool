import { route, body, z } from "@/lib/api";
import { regenerateSection } from "@/lib/services/resume";

const Input = z.object({ sectionId: z.string().min(1).max(64), replaceManual: z.boolean().optional(), mode: z.enum(["ai", "assemble"]).optional() });
/** Regenerate one section into a new draft; manual entries are kept unless replaceManual is true. */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Input);
  return { version: await regenerateSection(user.id, params.id, input.sectionId, { replaceManual: input.replaceManual, mode: input.mode }) };
});
