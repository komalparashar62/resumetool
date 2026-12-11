import { route, body } from "@/lib/api";
import { deleteContact, getContact, updateContact } from "@/lib/services/tracker";
import { ContactPatchBody } from "@/lib/services/tracker/schemas";

export const GET = route<{ id: string }>(async ({ user, params }) => ({ contact: getContact(user.id, params.id) }));

export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, ContactPatchBody);
  return { contact: updateContact(user.id, params.id, input) };
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => deleteContact(user.id, params.id));
