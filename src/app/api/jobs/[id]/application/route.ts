import { route } from "@/lib/api";
import { getJobApplicationWorkspace } from "@/lib/services/tracker";

/** Application tab data: attempts, submitted snapshot, timeline, interviews, contacts, offers and exports. */
export const GET = route<{ id: string }>(async ({ user, params }) => getJobApplicationWorkspace(user.id, params.id));
