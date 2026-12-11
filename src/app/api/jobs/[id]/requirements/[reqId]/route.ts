import { route, body, z } from "@/lib/api";
import { MANDATORY_STATES, PRIORITIES, REQUIREMENT_CATEGORIES, updateRequirement } from "@/lib/services/jobs";

const Patch = z.object({
  term: z.string().min(1).max(200).optional(),
  category: z.enum(REQUIREMENT_CATEGORIES).optional(),
  mandatoryState: z.enum(MANDATORY_STATES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  critical: z.boolean().optional(),
  isHardCondition: z.boolean().optional(),
  excluded: z.boolean().optional(),
});

/** Correct a requirement (category, mandatory state, priority, critical, hard condition, exclude). */
export const PATCH = route<{ id: string; reqId: string }>(async ({ user, params, req }) => {
  const input = await body(req, Patch);
  return { requirement: updateRequirement(user.id, params.id, params.reqId, input) };
});
