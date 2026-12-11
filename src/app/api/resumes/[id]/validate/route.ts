import { route } from "@/lib/api";
import { validateResume } from "@/lib/services/resume";

/** Render PDF/DOCX/TXT, extract independently and run ATS checks; draft → validated when everything critical passes. */
export const POST = route<{ id: string }>(async ({ user, params }) => validateResume(user.id, params.id));
