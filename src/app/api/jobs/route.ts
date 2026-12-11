import { route, body, query, z } from "@/lib/api";
import { createJob, listJobs } from "@/lib/services/jobs";

export const GET = route(async ({ user, req }) => {
  const q = query(req);
  return { jobs: listJobs(user.id, { q: q.get("q"), status: q.get("status"), includeArchived: q.get("archived") === "1" }) };
});

const Create = z.object({
  text: z.string().max(100_000).nullable().optional(),
  url: z.string().max(2000).nullable().optional(),
  title: z.string().max(300).nullable().optional(),
  company: z.string().max(200).nullable().optional(),
  location: z.string().max(300).nullable().optional(),
  language: z.string().max(40).nullable().optional(),
});

export const POST = route(async ({ user, req }) => {
  const input = await body(req, Create);
  return createJob(user.id, input);
});
