import { route } from "@/lib/api";
import { deleteResource } from "@/lib/services/learning";

export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  deleteResource(user.id, params.id);
  return { ok: true };
});
