import { route, body, z } from "@/lib/api";
import { getJobWorkspace, overrideEligibility } from "@/lib/services/jobs";

export const GET = route<{ id: string }>(async ({ user, params }) => ({ eligibility: getJobWorkspace(user.id, params.id).analysis?.eligibility ?? [] }));

const Put = z.object({
  requirementId: z.string().nullable(),
  condition: z.string().min(1).max(2000),
  state: z.enum(["meets", "does_not_meet", "unknown", "not_applicable"]).nullable(),
  note: z.string().max(1000).nullable().optional(),
});

/** User override of an eligibility item (logged in the audit trail). State null clears it. */
export const PUT = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Put);
  return { analysis: overrideEligibility(user.id, params.id, input) };
});
