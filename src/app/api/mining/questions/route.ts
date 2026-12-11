import { route, body, z } from "@/lib/api";
import { generateQuestions, listQuestions } from "@/lib/services/profile/mining";

/** Questions for a target (?targetType=&targetId=) or all of the user's mining questions. */
export const GET = route(async ({ user, req }) => {
  const sp = req.nextUrl.searchParams;
  return { questions: listQuestions(user.id, sp.get("targetType") ?? undefined, sp.get("targetId") ?? undefined) };
});

const Input = z.object({ targetType: z.enum(["requirement", "project", "experience"]), targetId: z.string().min(1).max(64) });

/** Generate focused questions; previously answered topics are never repeated. */
export const POST = route(async ({ user, req }) => {
  const { targetType, targetId } = await body(req, Input);
  return generateQuestions(user.id, targetType, targetId);
});
