import { route } from "@/lib/api";
import { getOwned } from "@/lib/services/ownership";
import { schema } from "@/lib/db";
import { researchView } from "@/lib/services/research";

/** A single research snapshot (any version) with its sources. */
export const GET = route<{ id: string }>(async ({ user, params }) => {
  const v = getOwned(schema.researchVersions, params.id, user.id, "Research version");
  return researchView(user.id, { jobId: v.companyId ? undefined : (v.jobId ?? undefined), companyId: v.companyId ?? undefined, versionId: v.id });
});
