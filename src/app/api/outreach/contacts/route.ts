import { route, query } from "@/lib/api";
import { badRequest } from "@/lib/errors";
import { contactSuggestions } from "@/lib/services/outreach";

/** Saved contacts + search links the user opens themselves. Never invents people or contact details. */
export const GET = route(async ({ user, req }) => {
  const jobId = query(req).get("jobId");
  if (!jobId) throw badRequest("jobId is required");
  return contactSuggestions(user.id, jobId);
});
