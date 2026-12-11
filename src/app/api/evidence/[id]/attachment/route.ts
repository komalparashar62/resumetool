import { route } from "@/lib/api";
import { badRequest } from "@/lib/errors";
import { fileResponse } from "@/lib/files";
import { attachToEvidence, detachFromEvidence, readAttachment } from "@/lib/services/profile/attachments";

/** Download the supporting document (ownership checked). */
export const GET = route<{ id: string }>(async ({ user, params }) => {
  const a = readAttachment(user.id, params.id);
  return fileResponse(a.buf, a.filename, a.mime);
});

/** Upload a supporting document to the vault and link it to this evidence. */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const form = await req.formData();
  const file = form.get("file");
  if (!file || typeof file === "string") throw badRequest("Choose a file to attach");
  const f = file as File;
  return attachToEvidence(user.id, params.id, { name: f.name, type: f.type, bytes: Buffer.from(await f.arrayBuffer()) });
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => detachFromEvidence(user.id, params.id));
