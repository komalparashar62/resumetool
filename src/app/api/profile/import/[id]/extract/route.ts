import { route } from "@/lib/api";
import { runImportExtraction } from "@/lib/services/profile/import";

/** Retry AI extraction for a pending import (e.g. after configuring a provider). */
export const POST = route<{ id: string }>(async ({ user, params }) => runImportExtraction(user.id, params.id));
