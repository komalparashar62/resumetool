import { route, body, z } from "@/lib/api";
import { adzunaStatus, deleteConnection, getConnection, upsertConnection } from "@/lib/services/integrations/connections";
import { badRequest } from "@/lib/errors";
import { audit } from "@/lib/audit";

const Put = z.object({ appId: z.string().trim().min(3).max(100), appKey: z.string().trim().min(6).max(200).nullable().optional() });

export const GET = route(async ({ user }) => ({ adzuna: adzunaStatus(user.id) }));

/** Save Adzuna API credentials (key encrypted; never returned). */
export const PUT = route(async ({ user, req }) => {
  const input = await body(req, Put);
  const existing = getConnection(user.id, "adzuna");
  if (!input.appKey && !existing?.encryptedSecret) throw badRequest("Enter the Adzuna app key.");
  upsertConnection(user.id, { kind: "jobs", provider: "adzuna", config: { appId: input.appId }, ...(input.appKey ? { secret: input.appKey } : {}), status: "untested", lastError: null });
  audit(user.id, "integrations.adzuna.saved", "provider_connection", null, {});
  return { adzuna: adzunaStatus(user.id) };
});

export const DELETE = route(async ({ user }) => {
  deleteConnection(user.id, "adzuna");
  return { adzuna: adzunaStatus(user.id) };
});
