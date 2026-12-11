import { route, body } from "@/lib/api";
import { applicationView, markApplied } from "@/lib/services/tracker";
import { MarkAppliedBody } from "@/lib/services/tracker/schemas";

/** Explicit user confirmation that this attempt was submitted (CareerOS never submits applications). */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, MarkAppliedBody);
  return { application: applicationView(user.id, markApplied(user.id, params.id, input)) };
});
