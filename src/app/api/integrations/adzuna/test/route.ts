import { route, body, z } from "@/lib/api";
import { adzunaStatus, getAdzunaCredentials, upsertConnection } from "@/lib/services/integrations/connections";
import { adzunaAdapter } from "@/lib/discover/adapters";
import { AppError, notConfigured } from "@/lib/errors";
import { nowIso } from "@/lib/util";

const Body = z.object({ country: z.string().trim().toLowerCase().regex(/^[a-z]{2}$/).default("gb") });

/** Test the Adzuna credentials with a one-result query. */
export const POST = route(async ({ user, req }) => {
  const { country } = await body(req, Body);
  const creds = getAdzunaCredentials(user.id);
  if (!creds) throw notConfigured("Adzuna", "Adzuna is not configured: add your App ID and App key.");
  try {
    const r = await adzunaAdapter(creds).search({ query: "engineer", filters: { country } });
    if (creds.origin === "settings") upsertConnection(user.id, { kind: "jobs", provider: "adzuna", status: "connected", lastTestedAt: nowIso(), lastError: null });
    return { ok: true, message: `Adzuna responded with ${r.length} result(s) for a test query.`, adzuna: adzunaStatus(user.id) };
  } catch (e) {
    const msg = e instanceof AppError ? e.message : "Adzuna test failed.";
    if (creds.origin === "settings") upsertConnection(user.id, { kind: "jobs", provider: "adzuna", status: "error", lastTestedAt: nowIso(), lastError: msg });
    return { ok: false, message: msg, adzuna: adzunaStatus(user.id) };
  }
});
