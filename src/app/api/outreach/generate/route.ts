import { route, body, z } from "@/lib/api";
import { generateOutreach } from "@/lib/services/outreach";
import { OUTREACH_TYPES } from "@/lib/outreach/checks";

const Gen = z.object({
  jobId: z.string().min(1),
  type: z.enum(OUTREACH_TYPES),
  tone: z.string().max(50).nullable().optional(),
  charLimit: z.number().int().min(0).max(20000).nullable().optional(),
  recipient: z.object({ name: z.string().max(200).nullable().optional(), role: z.string().max(200).nullable().optional() }).nullable().optional(),
  contactId: z.string().nullable().optional(),
  userDraft: z.string().max(20000).nullable().optional(),
  evidenceIds: z.array(z.string()).max(100).nullable().optional(),
  variantCount: z.number().int().min(2).max(3).nullable().optional(),
});

/** AI drafting (outreach_draft): 2–3 editable variants from approved evidence. Never sends anything. */
export const POST = route(async ({ user, req }) => {
  const input = await body(req, Gen);
  return generateOutreach(user.id, input);
});
