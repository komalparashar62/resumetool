import { route, body, z } from "@/lib/api";
import { regenerateTeardownSection, teardownView } from "@/lib/services/teardown";

const Regen = z.object({ instructions: z.string().max(1000).nullable().optional() });

/** Regenerate one section independently. */
export const POST = route<{ id: string; key: string }>(async ({ user, params, req }) => {
  const input = await body(req, Regen);
  await regenerateTeardownSection(user.id, params.id, params.key, { instructions: input.instructions ?? null });
  return teardownView(user.id, params.id);
});
