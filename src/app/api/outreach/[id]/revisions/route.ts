import { route, body, z } from "@/lib/api";
import { saveRevision } from "@/lib/services/outreach";

const Rev = z.object({
  content: z.string().min(1).max(20000),
  evidenceIds: z.array(z.string()).max(100).nullable().optional(),
  charLimit: z.number().int().min(0).max(20000).nullable().optional(),
  tone: z.string().max(50).nullable().optional(),
});

/** Save an edit as a new version (earlier versions are kept unchanged). */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Rev);
  return saveRevision(user.id, params.id, input);
});
