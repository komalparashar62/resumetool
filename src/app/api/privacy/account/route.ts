import { route, body, z } from "@/lib/api";
import { accountFootprint, deleteAccount } from "@/lib/services/admin/privacy";
import { endSession } from "@/lib/auth";

export const GET = route(async ({ user }) => ({ footprint: accountFootprint(user.id) }));

export const DELETE = route(async ({ user, req }) => {
  const { confirmEmail } = await body(req, z.object({ confirmEmail: z.string() }));
  deleteAccount(user.id, confirmEmail);
  await endSession();
  return { ok: true };
});
