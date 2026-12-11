import { route, body } from "@/lib/api";
import { applicationView, getApplication, updateApplication } from "@/lib/services/tracker";
import { ApplicationPatchBody } from "@/lib/services/tracker/schemas";

export const GET = route<{ id: string }>(async ({ user, params }) => ({ application: applicationView(user.id, getApplication(user.id, params.id)) }));

/** Edit application details, follow-up date and archive state. Submitted snapshots are not editable. */
export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, ApplicationPatchBody);
  const app = updateApplication(user.id, params.id, { ...input, followUpDate: input.followUpDate === "" ? null : input.followUpDate });
  return { application: applicationView(user.id, app) };
});
