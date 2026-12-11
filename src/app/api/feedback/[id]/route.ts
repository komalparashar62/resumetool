import { route, body } from "@/lib/api";
import { deleteFeedback, getFeedback, updateFeedback } from "@/lib/services/feedback";
import { FeedbackBody } from "../schema";

export const GET = route<{ id: string }>(async ({ user, params }) => ({ feedback: getFeedback(user.id, params.id) }));

export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, FeedbackBody);
  return { feedback: updateFeedback(user.id, params.id, input) };
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => deleteFeedback(user.id, params.id));
