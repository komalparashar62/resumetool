import { route } from "@/lib/api";
import { downloadExport } from "@/lib/services/resume";

/** Download an exported resume file (ownership-checked; other users get 404). */
export const GET = route<{ id: string }>(async ({ user, params }) => downloadExport(user.id, params.id));
