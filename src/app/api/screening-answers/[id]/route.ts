import { route, body } from "@/lib/api";
import { deleteAnswer, getAnswer, updateAnswer } from "@/lib/services/screening";
import { AnswerBody } from "../schema";

export const GET = route<{ id: string }>(async ({ user, params }) => ({ answer: getAnswer(user.id, params.id) }));

export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, AnswerBody.partial());
  return { answer: updateAnswer(user.id, params.id, input) };
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => deleteAnswer(user.id, params.id));
