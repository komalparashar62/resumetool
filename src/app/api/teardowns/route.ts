import { route, body, query, z } from "@/lib/api";
import { createTeardown, listTeardowns, teardownJobOptions } from "@/lib/services/teardown";
import { PastedSourcesSchema } from "@/lib/research/schemas";

export const GET = route(async ({ user, req }) => ({ teardowns: listTeardowns(user.id, query(req).get("jobId")), jobs: teardownJobOptions(user.id) }));

const Create = z.object({
  jobId: z.string().min(1),
  productName: z.string().trim().min(1).max(200),
  useSearch: z.boolean().optional(),
  pastedSources: PastedSourcesSchema,
});

export const POST = route(async ({ user, req }) => {
  const input = await body(req, Create);
  const t = await createTeardown(user.id, { jobId: input.jobId, productName: input.productName, useSearch: input.useSearch, pastedSources: input.pastedSources?.map((p) => ({ url: p.url ?? null, title: p.title ?? null, text: p.text })) });
  return { teardown: { id: t.id } };
});
