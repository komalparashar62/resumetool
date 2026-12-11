import { route, body, z } from "@/lib/api";
import { transferToPlan } from "@/lib/services/mock";

const Transfer = z.object({ items: z.array(z.object({ title: z.string().min(1).max(500), description: z.string().max(2000).nullable().optional() })).min(1).max(30) });

/** Add selected practice items to the interview prep plan (prep_tasks, origin "mock"). */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Transfer);
  return transferToPlan(user.id, params.id, input.items);
});
