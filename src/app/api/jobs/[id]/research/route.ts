import { route, body, query, z } from "@/lib/api";
import { researchView, runCompanyResearch } from "@/lib/services/research";
import { PastedSourcesSchema } from "@/lib/research/schemas";

export const GET = route<{ id: string }>(async ({ user, params, req }) => {
  return researchView(user.id, { jobId: params.id, versionId: query(req).get("versionId") });
});

const Run = z.object({
  refresh: z.boolean().optional(),
  manualNotes: z.string().max(20000).nullable().optional(),
  pastedSources: PastedSourcesSchema,
});

/** Run (or refresh) company research. Provider outages produce a failed/partial version, never lose previous snapshots. */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Run);
  const version = await runCompanyResearch(user.id, { jobId: params.id, refresh: input.refresh ?? true, manualNotes: input.manualNotes ?? null, pastedSources: input.pastedSources?.map((p) => ({ url: p.url ?? null, title: p.title ?? null, text: p.text })) });
  return { version: { id: version.id, status: version.status, error: version.error }, ...researchView(user.id, { jobId: params.id, versionId: version.id }) };
});
