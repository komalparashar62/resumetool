import { route, body, query, z } from "@/lib/api";
import { generateInterviewPlan, planView, updatePlanSettings } from "@/lib/services/interview";
import { DateOnly } from "@/lib/research/schemas";

export const GET = route<{ id: string }>(async ({ user, params, req }) => planView(user.id, params.id, query(req).get("planId")));

const Generate = z.object({
  interviewDate: DateOnly.nullable().optional(),
  hoursPerDay: z.number().min(0.25).max(16).nullable().optional(),
});

/** Generate or regenerate (new version) the plan. Completed tasks, manual tasks and your answers are preserved. */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Generate);
  const plan = await generateInterviewPlan(user.id, params.id, { interviewDate: input.interviewDate, hoursPerDay: input.hoursPerDay });
  return { planId: plan.id, ...planView(user.id, params.id) };
});

const Round = z.object({
  id: z.string().max(100).default(""),
  name: z.string().trim().min(1).max(200),
  type: z.string().trim().max(60).default("other"),
  reported: z.boolean().default(false),
  date: DateOnly.nullable().optional(),
});
const Patch = z.object({
  interviewDate: DateOnly.nullable().optional(),
  hoursPerDay: z.number().min(0.25).max(16).nullable().optional(),
  rounds: z.array(Round).max(20).optional(),
});

/** Edit interview date, hours per day or rounds; the schedule is rebuilt and completion kept. */
export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Patch);
  updatePlanSettings(user.id, params.id, { interviewDate: input.interviewDate, hoursPerDay: input.hoursPerDay, rounds: input.rounds?.map((r) => ({ ...r, date: r.date ?? null })) });
  return planView(user.id, params.id);
});
