import { route, body, z, query } from "@/lib/api";
import { disconnectGoogle, googleStatus, removeGoogleClient, saveGoogleClient } from "@/lib/services/integrations/google";

const Put = z.object({ clientId: z.string().trim().min(10).max(300), clientSecret: z.string().trim().min(6).max(300).nullable().optional() });

/** Save OAuth client credentials (the secret is encrypted server-side and never returned). */
export const PUT = route(async ({ user, req }) => {
  const input = await body(req, Put);
  return { google: saveGoogleClient(user.id, input) };
});

/** Disconnect: revoke at Google, delete tokens, stop sync. `?removeClient=1` also deletes stored client credentials. */
export const DELETE = route(async ({ user, req }) => {
  if (query(req).get("removeClient") === "1") return { google: await removeGoogleClient(user.id), revoked: true };
  const r = await disconnectGoogle(user.id);
  return { ...r, google: googleStatus(user.id) };
});
