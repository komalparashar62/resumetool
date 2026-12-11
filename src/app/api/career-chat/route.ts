import { route, body, z } from "@/lib/api";
import { createThread, listThreads } from "@/lib/services/chat";

const Create = z.object({ title: z.string().trim().max(200).nullable().optional(), jobId: z.string().min(1).nullable().optional() });

export const GET = route(async ({ user }) => ({ threads: listThreads(user.id) }));

export const POST = route(async ({ user, req }) => {
  const input = await body(req, Create);
  return { thread: createThread(user.id, input) };
});
