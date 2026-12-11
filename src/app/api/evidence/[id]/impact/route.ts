import { route } from "@/lib/api";
import { deleteImpact } from "@/lib/services/profile";

export const GET = route<{ id: string }>(async ({ user, params }) => ({ impact: deleteImpact(user.id, "evidence", params.id) }));
