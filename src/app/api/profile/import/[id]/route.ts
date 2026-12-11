import { route } from "@/lib/api";
import { getImport, markImportReviewed } from "@/lib/services/profile/import";

/** Import details including the raw extracted text (for manual entry beside it). */
export const GET = route<{ id: string }>(async ({ user, params }) => ({ import: getImport(user.id, params.id) }));

/** Mark an extracted import as reviewed (hides its suggestions from the review screen; drafts are unaffected). */
export const PATCH = route<{ id: string }>(async ({ user, params }) => ({ import: markImportReviewed(user.id, params.id) }));
