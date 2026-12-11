import { route, body, z } from "@/lib/api";
import { getOwned } from "@/lib/services/ownership";
import { schema } from "@/lib/db";
import { addRequirement, currentJdVersion, listRequirementsForVersion, MANDATORY_STATES, PRIORITIES, REQUIREMENT_CATEGORIES } from "@/lib/services/jobs";

export const GET = route<{ id: string }>(async ({ user, params }) => {
  const job = getOwned(schema.jobs, params.id, user.id, "Job");
  const jdv = currentJdVersion(user.id, job);
  return { requirements: listRequirementsForVersion(user.id, jdv.id) };
});

const Add = z.object({
  term: z.string().min(1).max(200),
  quote: z.string().max(2000).nullable().optional(),
  spanStart: z.number().int().nullable().optional(),
  spanEnd: z.number().int().nullable().optional(),
  category: z.enum(REQUIREMENT_CATEGORIES),
  mandatoryState: z.enum(MANDATORY_STATES),
  priority: z.enum(PRIORITIES).optional(),
  critical: z.boolean().optional(),
  isHardCondition: z.boolean().optional(),
  rationale: z.string().max(1000).nullable().optional(),
});

export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Add);
  return { requirement: addRequirement(user.id, params.id, input) };
});
