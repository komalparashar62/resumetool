import { route } from "@/lib/api";
import { listDuplicateGroups } from "@/lib/services/tracker";

/** Duplicate review groups. Read-only: never merges or deletes jobs. */
export const GET = route(async ({ user }) => ({ groups: listDuplicateGroups(user.id) }));
