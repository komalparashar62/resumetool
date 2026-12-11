import { route } from "@/lib/api";
import { restoreResumeVersion } from "@/lib/services/resume";

/** Restore this version as a new draft (works for submitted versions too). */
export const POST = route<{ id: string }>(async ({ user, params }) => ({ version: restoreResumeVersion(user.id, params.id) }));
