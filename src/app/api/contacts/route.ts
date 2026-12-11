import { route, body, query } from "@/lib/api";
import { createContact, listContacts } from "@/lib/services/tracker";
import { ContactCreateBody } from "@/lib/services/tracker/schemas";

export const GET = route(async ({ user, req }) => ({ contacts: listContacts(user.id, { jobId: query(req).get("jobId") }) }));

export const POST = route(async ({ user, req }) => {
  const input = await body(req, ContactCreateBody);
  return { contact: createContact(user.id, input) };
});
