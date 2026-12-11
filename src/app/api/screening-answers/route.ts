import { route, body, query } from "@/lib/api";
import { AnswerBody } from "./schema";
import { createAnswer, listAnswers } from "@/lib/services/screening";


export const GET = route(async ({ user, req }) => {
  const q = query(req);
  return { answers: listAnswers(user.id, { jobId: q.get("jobId"), tag: q.get("tag"), q: q.get("q") }) };
});

export const POST = route(async ({ user, req }) => {
  const input = await body(req, AnswerBody);
  return { answer: createAnswer(user.id, input) };
});
