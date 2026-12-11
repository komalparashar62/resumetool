import { route } from "@/lib/api";
import { deleteDraftFamily, getDraftDetail } from "@/lib/services/outreach";

export const GET = route<{ id: string }>(async ({ user, params }) => getDraftDetail(user.id, params.id));

/** Deletes the draft and all its revisions. */
export const DELETE = route<{ id: string }>(async ({ user, params }) => deleteDraftFamily(user.id, params.id));
