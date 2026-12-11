import { route, body } from "@/lib/api";
import { deleteInterview, getInterview, updateInterview } from "@/lib/services/tracker";
import { InterviewPatchBody } from "@/lib/services/tracker/schemas";

export const GET = route<{ id: string }>(async ({ user, params }) => ({ interview: getInterview(user.id, params.id) }));

export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, InterviewPatchBody);
  return { interview: updateInterview(user.id, params.id, input) };
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => deleteInterview(user.id, params.id));
