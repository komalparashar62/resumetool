import { route, body, query, z } from "@/lib/api";
import { createManualDraft, listDrafts } from "@/lib/services/outreach";
import { OUTREACH_TYPES } from "@/lib/outreach/checks";
import { getOwned } from "@/lib/services/ownership";
import { schema } from "@/lib/db";

export const GET = route(async ({ user, req }) => {
  const jobId = query(req).get("jobId");
  if (jobId) getOwned(schema.jobs, jobId, user.id, "Job");
  return { drafts: listDrafts(user.id, { jobId }) };
});

const Recipient = z.object({ name: z.string().max(200).nullable().optional(), role: z.string().max(200).nullable().optional() }).nullable().optional();
const Manual = z.object({
  jobId: z.string().nullable().optional(),
  type: z.enum(OUTREACH_TYPES),
  tone: z.string().max(50).nullable().optional(),
  charLimit: z.number().int().min(0).max(20000).nullable().optional(),
  recipient: Recipient,
  contactId: z.string().nullable().optional(),
  content: z.string().min(1).max(20000),
  evidenceIds: z.array(z.string()).max(100).nullable().optional(),
});

/** Manual draft (no AI needed). */
export const POST = route(async ({ user, req }) => {
  const input = await body(req, Manual);
  return createManualDraft(user.id, input);
});
