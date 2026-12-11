import { route, body, z } from "@/lib/api";
import { startPrepareRun } from "@/lib/services/orchestrator";

const Input = z.object({ idempotencyKey: z.string().min(8).max(100).nullable().optional() });

/** Start the one-click "Prepare application" run. Returns immediately; poll GET /api/runs/{id}. */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Input);
  const run = startPrepareRun(user.id, params.id, { idempotencyKey: input.idempotencyKey ?? null });
  return { run };
});
