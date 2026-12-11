import { route } from "@/lib/api";
import { deleteSession, getSessionDetail } from "@/lib/services/mock";

export const GET = route<{ id: string }>(async ({ user, params }) => getSessionDetail(user.id, params.id));
export const DELETE = route<{ id: string }>(async ({ user, params }) => deleteSession(user.id, params.id));
