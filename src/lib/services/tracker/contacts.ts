import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "../../db";
import { newId, nowIso } from "../../util";
import { badRequest } from "../../errors";
import { audit } from "../../audit";
import { getOwned } from "../ownership";

export interface ContactInput {
  name: string;
  role?: string | null;
  email?: string | null;
  linkedinUrl?: string | null;
  origin?: "user" | "sourced";
  sourceUrl?: string | null;
  notes?: string | null;
  jobId?: string | null;
  companyId?: string | null;
}

const isHttpUrl = (s: string) => {
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
};

function validate(c: { origin?: string | null; sourceUrl?: string | null; email?: string | null; linkedinUrl?: string | null }) {
  if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) throw badRequest("Email address looks invalid");
  if (c.linkedinUrl && !isHttpUrl(c.linkedinUrl)) throw badRequest("LinkedIn URL must be an http(s) URL");
  if (c.sourceUrl && !isHttpUrl(c.sourceUrl)) throw badRequest("Source URL must be an http(s) URL");
  if (c.origin === "sourced" && !c.sourceUrl) throw badRequest("A sourced contact needs the URL where you found the details");
}

export function listContacts(userId: string, opts: { jobId?: string | null } = {}) {
  const rows = getDb().select().from(schema.contacts).where(eq(schema.contacts.userId, userId)).orderBy(desc(schema.contacts.updatedAt)).all();
  if (!opts.jobId) return rows;
  const job = getOwned(schema.jobs, opts.jobId, userId, "Job");
  return rows.filter((c) => c.jobId === job.id || (job.companyId && c.companyId === job.companyId));
}

export function getContact(userId: string, id: string) {
  return getOwned(schema.contacts, id, userId, "Contact");
}

export function createContact(userId: string, input: ContactInput) {
  if (!input.name.trim()) throw badRequest("Name is required");
  const email = input.email?.trim() || null;
  const linkedinUrl = input.linkedinUrl?.trim() || null;
  const sourceUrl = input.sourceUrl?.trim() || null;
  const origin = input.origin ?? "user";
  validate({ origin, sourceUrl, email, linkedinUrl });
  let companyId = input.companyId ?? null;
  if (companyId) getOwned(schema.companies, companyId, userId, "Company");
  if (input.jobId) {
    const job = getOwned(schema.jobs, input.jobId, userId, "Job");
    companyId = companyId ?? job.companyId;
  }
  const now = nowIso();
  const id = newId();
  getDb()
    .insert(schema.contacts)
    .values({ id, userId, jobId: input.jobId ?? null, companyId, name: input.name.trim(), role: input.role?.trim() || null, email, linkedinUrl, origin, sourceUrl, notes: input.notes ?? null, createdAt: now, updatedAt: now })
    .run();
  audit(userId, "tracker.contact_create", "contact", id, { origin });
  return getContact(userId, id);
}

export function updateContact(userId: string, id: string, patch: Partial<ContactInput>) {
  const c = getContact(userId, id);
  const next = {
    name: patch.name !== undefined ? patch.name.trim() : c.name,
    role: patch.role !== undefined ? patch.role?.trim() || null : c.role,
    email: patch.email !== undefined ? patch.email?.trim() || null : c.email,
    linkedinUrl: patch.linkedinUrl !== undefined ? patch.linkedinUrl?.trim() || null : c.linkedinUrl,
    origin: patch.origin ?? (c.origin as "user" | "sourced"),
    sourceUrl: patch.sourceUrl !== undefined ? patch.sourceUrl?.trim() || null : c.sourceUrl,
    notes: patch.notes !== undefined ? patch.notes : c.notes,
    jobId: patch.jobId !== undefined ? patch.jobId : c.jobId,
    companyId: patch.companyId !== undefined ? patch.companyId : c.companyId,
  };
  if (!next.name) throw badRequest("Name is required");
  validate(next);
  if (next.jobId && next.jobId !== c.jobId) getOwned(schema.jobs, next.jobId, userId, "Job");
  if (next.companyId && next.companyId !== c.companyId) getOwned(schema.companies, next.companyId, userId, "Company");
  getDb()
    .update(schema.contacts)
    .set({ ...next, updatedAt: nowIso() })
    .where(and(eq(schema.contacts.id, c.id), eq(schema.contacts.userId, userId)))
    .run();
  return getContact(userId, c.id);
}

/** Delete a contact and unlink it from any application that referenced it as the recruiter. */
export function deleteContact(userId: string, id: string) {
  const c = getContact(userId, id);
  const db = getDb();
  db.update(schema.applications)
    .set({ recruiterContactId: null, updatedAt: nowIso() })
    .where(and(eq(schema.applications.userId, userId), eq(schema.applications.recruiterContactId, c.id)))
    .run();
  db.delete(schema.contacts).where(eq(schema.contacts.id, c.id)).run();
  audit(userId, "tracker.contact_delete", "contact", c.id);
  return { ok: true };
}
