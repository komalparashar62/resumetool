import { route } from "@/lib/api";
import { revokeConnection, providerStatus } from "@/lib/services/admin/providers";

export const DELETE = route<{ provider: string }>(async ({ user, params }) => {
  revokeConnection(user.id, params.provider);
  return { ok: true, status: providerStatus(user.id) };
});
