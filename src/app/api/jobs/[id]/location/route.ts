import { route, body, z } from "@/lib/api";
import { confirmLocation } from "@/lib/services/jobs";

const Put = z.object({ locationText: z.string().min(1).max(300), countryCode: z.string().max(10).nullable() });

/** Confirm the target location / country profile (required before country-specific export). */
export const PUT = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Put);
  return { job: confirmLocation(user.id, params.id, input) };
});
