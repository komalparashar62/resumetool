import { route, body, z } from "@/lib/api";
import { getJobWorkspace, overrideMatch } from "@/lib/services/jobs";

export const GET = route<{ id: string }>(async ({ user, params }) => ({ matches: getJobWorkspace(user.id, params.id).analysis?.matches ?? [] }));

const Put = z.object({
  requirementId: z.string().min(1),
  state: z.enum(["supported", "partial", "none", "unknown", "contradicted"]).nullable(),
  evidenceIds: z.array(z.string()).max(20).optional(),
  rationale: z.string().max(1000).nullable().optional(),
});

/** Manual match-state override (state null clears it). Scores are recalculated deterministically. */
export const PUT = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Put);
  return { analysis: overrideMatch(user.id, params.id, input) };
});
