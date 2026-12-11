import { route, body } from "@/lib/api";
import { schema } from "@/lib/db";
import { getOwned } from "@/lib/services/ownership";
import { DiscoveredPatchSchema } from "@/lib/discover/schemas";
import { deleteDiscovered, patchDiscovered } from "@/lib/services/discover";

export const GET = route<{ id: string }>(async ({ user, params }) => ({ job: getOwned(schema.discoveredJobs, params.id, user.id, "Discovered job") }));

/** Mark viewed/dismissed, or link the saved job created through the normal intake flow (savedJobId). */
export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, DiscoveredPatchSchema);
  return { job: patchDiscovered(user.id, params.id, input) };
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  deleteDiscovered(user.id, params.id);
  return { ok: true };
});
