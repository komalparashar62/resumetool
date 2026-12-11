import { route, body } from "@/lib/api";
import { applicationView, changeStatus } from "@/lib/services/tracker";
import { StatusChangeBody } from "@/lib/services/tracker/schemas";

/** Change tracker status (flexible transitions; reopen needs a reason; "applied" needs Mark applied). */
const handler = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, StatusChangeBody);
  const r = changeStatus(user.id, params.id, input);
  return { job: { id: r.job.id, status: r.job.status, statusChangedAt: r.job.statusChangedAt }, application: applicationView(user.id, r.application), changed: r.changed };
});
export const POST = handler;
export const PUT = handler;
