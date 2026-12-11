import { route } from "@/lib/api";
import { getOwned } from "@/lib/services/ownership";
import { schema } from "@/lib/db";
import { classifySource } from "@/lib/research/sources";

/** A recorded source (retrieved or pasted by the user). */
export const GET = route<{ id: string }>(async ({ user, params }) => {
  const s = getOwned(schema.sources, params.id, user.id, "Source");
  return { source: { ...s, contentHash: undefined, kind: classifySource(s.url, { origin: s.origin }) } };
});
