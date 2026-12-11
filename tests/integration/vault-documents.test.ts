import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createTestUser, actAs, callRoute, db, schema } from "../helpers";
import { eq } from "drizzle-orm";
import { newId, nowIso } from "@/lib/util";
import { filesDir } from "@/lib/paths";
import * as docsRoute from "@/app/api/documents/route";
import * as docIdRoute from "@/app/api/documents/[id]/route";

function form(name: string, type: string, bytes: Buffer, fields: Record<string, string> = {}) {
  const f = new FormData();
  f.append("file", new File([new Uint8Array(bytes)], name, { type }));
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
}
const pdf = Buffer.from("%PDF-1.4\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF");

describe("document vault (FR-29)", () => {
  const a = createTestUser("Alice");
  const b = createTestUser("Bob");
  let jobId: string;
  let evidenceId: string;
  beforeAll(() => {
    const now = nowIso();
    jobId = newId();
    db().insert(schema.jobs).values({ id: jobId, userId: a.user.id, title: "Analyst", createdAt: now, updatedAt: now }).run();
    evidenceId = newId();
    db().insert(schema.evidence).values({ id: evidenceId, userId: a.user.id, claim: "Built a dashboard", status: "approved", createdAt: now, updatedAt: now }).run();
    actAs(a.token);
  });

  it("uploads with category and links, lists, downloads and deletes with file removal", async () => {
    const up = await callRoute(docsRoute.POST as any, { form: form("Certificate.pdf", "application/pdf", pdf, { category: "certificate", jobId, evidenceId, notes: "AWS cert" }) });
    expect(up.status).toBe(200);
    const doc = up.data.document;
    expect(doc).toMatchObject({ filename: "Certificate.pdf", category: "certificate", jobId, evidenceId, jobTitle: "Analyst", evidenceClaim: "Built a dashboard", mime: "application/pdf" });
    expect(doc.filePath).toBeUndefined(); // storage path is never exposed
    const list = await callRoute(docsRoute.GET as any, { url: "/api/documents?category=certificate" });
    expect(list.data.documents).toHaveLength(1);
    const dl = await callRoute(docIdRoute.GET as any, { params: { id: doc.id } });
    expect(dl.status).toBe(200);
    expect(dl.headers.get("content-disposition")).toContain("Certificate.pdf");
    expect(Buffer.compare(dl.data as Buffer, pdf)).toBe(0);
    const patched = await callRoute(docIdRoute.PATCH as any, { method: "PATCH", params: { id: doc.id }, body: { category: "evidence", jobId: null } });
    expect(patched.data.document).toMatchObject({ category: "evidence", jobId: null });

    db().update(schema.evidence).set({ attachmentDocumentId: doc.id }).where(eq(schema.evidence.id, evidenceId)).run();
    const impact = await callRoute(docIdRoute.GET as any, { url: `/api/documents/${doc.id}?impact=1`, params: { id: doc.id } });
    expect(impact.data.impact.linkedEvidence).toBe(1);
    const row = db().select().from(schema.documents).where(eq(schema.documents.id, doc.id)).get()!;
    const abs = path.join(filesDir(), row.filePath);
    expect(fs.existsSync(abs)).toBe(true);
    const del = await callRoute(docIdRoute.DELETE as any, { method: "DELETE", params: { id: doc.id } });
    expect(del.status).toBe(200);
    expect(fs.existsSync(abs)).toBe(false);
    expect(db().select().from(schema.documents).where(eq(schema.documents.id, doc.id)).get()).toBeUndefined();
    const ev = db().select().from(schema.evidence).where(eq(schema.evidence.id, evidenceId)).get()!;
    expect(ev.attachmentDocumentId).toBeNull();
    expect(ev.claim).toBe("Built a dashboard"); // evidence itself untouched
    expect((await callRoute(docIdRoute.GET as any, { params: { id: doc.id } })).status).toBe(404);
  });

  it("rejects invalid types, spoofed content, unknown categories and foreign links", async () => {
    expect((await callRoute(docsRoute.POST as any, { form: form("tool.exe", "application/octet-stream", Buffer.from("MZ...")) })).status).toBe(400);
    expect((await callRoute(docsRoute.POST as any, { form: form("fake.pdf", "application/pdf", Buffer.from("not a pdf")) })).status).toBe(400);
    expect((await callRoute(docsRoute.POST as any, { form: form("a.pdf", "application/pdf", pdf, { category: "secret" }) })).status).toBe(400);
    const now = nowIso();
    const otherJob = newId();
    db().insert(schema.jobs).values({ id: otherJob, userId: b.user.id, title: "Other", createdAt: now, updatedAt: now }).run();
    expect((await callRoute(docsRoute.POST as any, { form: form("a.pdf", "application/pdf", pdf, { jobId: otherJob }) })).status).toBe(404);
  });

  it("other users get 404 for download, update and delete", async () => {
    const up = await callRoute(docsRoute.POST as any, { form: form("notes.txt", "text/plain", Buffer.from("hello"), { category: "other" }) });
    expect(up.status).toBe(200);
    const id = up.data.document.id;
    actAs(b.token);
    expect((await callRoute(docIdRoute.GET as any, { params: { id } })).status).toBe(404);
    expect((await callRoute(docIdRoute.PATCH as any, { method: "PATCH", params: { id }, body: { notes: "x" } })).status).toBe(404);
    expect((await callRoute(docIdRoute.DELETE as any, { method: "DELETE", params: { id } })).status).toBe(404);
    expect((await callRoute(docsRoute.GET as any)).data.documents).toHaveLength(0);
    actAs(a.token);
    expect((await callRoute(docIdRoute.GET as any, { params: { id } })).status).toBe(200);
  });
});
