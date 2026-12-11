import { route, body, query, z } from "@/lib/api";
import { countryDetail, runCountryResearch } from "@/lib/services/countries";
import { PastedSourcesSchema } from "@/lib/research/schemas";

export const GET = route<{ country: string }>(async ({ user, params, req }) => countryDetail(user.id, decodeURIComponent(params.country), query(req).get("versionId")));

const Run = z.object({ refresh: z.boolean().optional(), pastedSources: PastedSourcesSchema, notes: z.string().max(20000).nullable().optional() });

/** Research a country (job market, visas, taxes, cost of living …). Outages store a failed version with an explicit error. */
export const POST = route<{ country: string }>(async ({ user, params, req }) => {
  const input = await body(req, Run);
  const country = decodeURIComponent(params.country);
  const v = await runCountryResearch(user.id, country, { refresh: input.refresh ?? true, notes: input.notes ?? null, pastedSources: input.pastedSources?.map((p) => ({ url: p.url ?? null, title: p.title ?? null, text: p.text })) });
  return { version: { id: v.id, status: v.status, error: v.error }, ...countryDetail(user.id, country, v.id) };
});
