import { describe, it, expect, beforeAll, afterEach } from "vitest";
import PDFDocument from "pdfkit";
import { Document, Packer, Paragraph } from "docx";
import { createTestUser, actAs, callRoute, db, schema } from "../helpers";
import { eq } from "drizzle-orm";
import { POST as importPost, GET as importList } from "@/app/api/profile/import/route";
import { GET as importGet } from "@/app/api/profile/import/[id]/route";
import { POST as importExtract } from "@/app/api/profile/import/[id]/extract/route";
import { GET as reviewGet, POST as reviewPost } from "@/app/api/profile/review/route";
import { PATCH as recordPatch } from "@/app/api/profile/[type]/[id]/route";
import { loadApprovedContext } from "@/lib/services/context";

export const RESUME_LINES = [
  "Jordan Example",
  "jordan@example.test",
  "Senior Product Manager at Acme Bank, 2020-01 - Present",
  "- Led the team that redesigned loan onboarding, cutting processing time by 30%",
  "- Defined the API integration roadmap with three partner banks",
  "Project: DLMS - Digitise loan management for branch staff",
  "- Wrote the requirements for the document workflow module",
  "Product Analyst at Beta Logistics, 2017-06 - 2020-06",
  "- Built weekly operations dashboards used by regional managers",
  "Skills: Product management, SQL, API design, Stakeholder management",
  "Education: MBA, Example Business School, 2015 - 2017",
  "Certification: Certified Scrum Product Owner, Scrum Alliance, 2019",
];

function makePdf(lines: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 50 });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    for (const l of lines) doc.text(l);
    doc.end();
  });
}

async function makeDocx(lines: string[]): Promise<Buffer> {
  const doc = new Document({ sections: [{ children: lines.map((l) => new Paragraph(l)) }] });
  return Buffer.from(await Packer.toBuffer(doc));
}

function form(buf: Buffer, name: string, type: string) {
  const f = new FormData();
  f.append("file", new File([new Uint8Array(buf)], name, { type }));
  return f;
}

let userA: ReturnType<typeof createTestUser>;
let userB: ReturnType<typeof createTestUser>;
beforeAll(() => {
  userA = createTestUser("Import A");
  userB = createTestUser("Import B");
});
afterEach(() => {
  process.env.CAREEROS_FIXTURE_AI = "1";
});

const draftsFor = (userId: string, table: any) => db().select().from(table).where(eq(table.userId, userId)).all() as any[];

describe("FR-01 resume import", () => {
  it("imports a readable PDF, stores a documents row and creates DRAFT records only", async () => {
    actAs(userA.token);
    const pdf = await makePdf(RESUME_LINES);
    const r = await callRoute(importPost as any, { form: form(pdf, "resume.pdf", "application/pdf") });
    expect(r.status).toBe(200);
    expect(r.data.unreadable).toBe(false);
    expect(r.data.ai).toBe("succeeded");
    expect(r.data.import.rawText).toContain("Acme Bank");
    expect(r.data.import.status).toBe("extracted");
    const docs = draftsFor(userA.user.id, schema.documents);
    expect(docs.some((d) => d.category === "resume" && d.id === r.data.import.documentId)).toBe(true);
    const exps = draftsFor(userA.user.id, schema.experiences);
    expect(exps.length).toBeGreaterThanOrEqual(1);
    for (const table of [schema.experiences, schema.education, schema.certifications, schema.skills, schema.projects, schema.evidence]) {
      for (const row of draftsFor(userA.user.id, table)) {
        expect(row.status).toBe("draft");
        expect(row.source).toBe("import");
        expect(row.approvedAt).toBeNull();
      }
    }
    // Nothing imported is usable as an approved fact.
    const ctx = loadApprovedContext(userA.user.id);
    expect(ctx.experiences.length + ctx.evidence.length + ctx.skills.length).toBe(0);
  });

  it("imports a DOCX and records source spans, confidence and uncertain fields; proficiency is never set", async () => {
    actAs(userB.token);
    const docx = await makeDocx(RESUME_LINES);
    const r = await callRoute(importPost as any, { form: form(docx, "resume.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document") });
    expect(r.status).toBe(200);
    expect(r.data.ai).toBe("succeeded");
    expect(r.data.created.experiences).toBe(2);
    expect(r.data.created.education).toBe(1);
    expect(r.data.created.certifications).toBe(1);
    expect(r.data.created.skills).toBe(4);
    expect(r.data.created.projects).toBe(1);
    const exps = draftsFor(userB.user.id, schema.experiences);
    const acme = exps.find((e) => e.employer === "Acme Bank");
    expect(acme.isCurrent).toBe(true);
    expect(acme.startDate).toBe("2020-01");
    expect(acme.sourceSpan).toContain("Senior Product Manager at Acme Bank");
    expect(acme.confidence).toBeGreaterThan(0.5);
    expect(acme.uncertainFields).toContain("employmentType");
    const skills = draftsFor(userB.user.id, schema.skills);
    expect(skills.every((s) => s.proficiency === null)).toBe(true);
    const projects = draftsFor(userB.user.id, schema.projects);
    expect(projects[0].projectStatus).toBeNull();
    expect(projects[0].experienceId).toBe(acme.id);
    const ev = draftsFor(userB.user.id, schema.evidence);
    const metricEv = ev.find((e) => e.claim.includes("30%"));
    expect(metricEv.metricValue).toBe("30");
    expect(metricEv.contribution).toBe("team");
    // Review screen lists the drafts and the import's suggested personal details.
    const rev = await callRoute(reviewGet as any);
    expect(rev.data.pending.count).toBeGreaterThan(5);
    expect(rev.data.imports[0].personal.full_name).toBe("Jordan Example");
    expect(rev.data.imports[0].isFixture).toBe(true);
  });

  it("rejected imported fields can never be used as approved facts; approval sets approvedAt", async () => {
    actAs(userB.token);
    const exps = draftsFor(userB.user.id, schema.experiences);
    const skills = draftsFor(userB.user.id, schema.skills);
    const acme = exps.find((e) => e.employer === "Acme Bank");
    const beta = exps.find((e) => e.employer === "Beta Logistics");
    // Inline edit before approval clears the edited uncertain field.
    const p = await callRoute(recordPatch as any, { method: "PATCH", params: { type: "experiences", id: acme.id }, body: { employmentType: "full_time" } });
    expect(p.status).toBe(200);
    expect(p.data.item.uncertainFields).not.toContain("employmentType");
    const appr = await callRoute(reviewPost as any, { body: { action: "approve", items: [{ type: "experiences", id: acme.id }, ...skills.slice(0, 2).map((s) => ({ type: "skills", id: s.id }))] } });
    expect(appr.status).toBe(200);
    expect(appr.data.succeeded).toBe(3);
    const rej = await callRoute(reviewPost as any, { body: { action: "reject", items: [{ type: "experiences", id: beta.id }, { type: "skills", id: skills[2].id }] } });
    expect(rej.data.succeeded).toBe(2);
    const approvedRow = db().select().from(schema.experiences).where(eq(schema.experiences.id, acme.id)).get()!;
    expect(approvedRow.status).toBe("approved");
    expect(approvedRow.approvedAt).toBeTruthy();
    const ctx = loadApprovedContext(userB.user.id);
    expect(ctx.experiences.map((e) => e.id)).toEqual([acme.id]);
    expect(ctx.skills.map((s) => s.id).sort()).toEqual(skills.slice(0, 2).map((s) => s.id).sort());
    expect(ctx.experiences.some((e) => e.id === beta.id)).toBe(false);
    expect(ctx.skills.some((s) => s.id === skills[2].id)).toBe(false);
  });

  it("handles an empty/scanned PDF gracefully and offers paste/manual entry", async () => {
    actAs(userA.token);
    const pdf = await makePdf([]);
    const r = await callRoute(importPost as any, { form: form(pdf, "scan.pdf", "application/pdf") });
    expect(r.status).toBe(200);
    expect(r.data.unreadable).toBe(true);
    expect(r.data.import.status).toBe("failed");
    expect(r.data.import.warnings.join(" ")).toMatch(/Paste your resume text instead, or enter your details manually/);
    // A corrupt "PDF" is also handled without a 500.
    const corrupt = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.from("garbage".repeat(20))]);
    const r2 = await callRoute(importPost as any, { form: form(corrupt, "broken.pdf", "application/pdf") });
    expect(r2.status).toBe(200);
    expect(r2.data.unreadable).toBe(true);
  });

  it("rejects unsupported and empty files", async () => {
    actAs(userA.token);
    const r = await callRoute(importPost as any, { form: form(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]), "photo.png", "image/png") });
    expect(r.status).toBe(400);
    expect(r.data.error.message).toMatch(/Unsupported file type/);
    const r2 = await callRoute(importPost as any, { form: form(Buffer.from("MZ binary"), "resume.exe", "application/octet-stream") });
    expect(r2.status).toBe(400);
    const r3 = await callRoute(importPost as any, { form: form(Buffer.alloc(0), "empty.txt", "text/plain") });
    expect(r3.status).toBe(400);
  });

  it("without an AI provider keeps the raw text for manual entry and can retry later", async () => {
    actAs(userA.token);
    process.env.CAREEROS_FIXTURE_AI = "0";
    const before = draftsFor(userA.user.id, schema.experiences).length;
    const r = await callRoute(importPost as any, { body: { text: RESUME_LINES.join("\n") } });
    expect(r.status).toBe(200);
    expect(r.data.ai).toBe("not_configured");
    expect(r.data.import.status).toBe("pending");
    expect(r.data.import.rawText).toContain("Beta Logistics");
    expect(draftsFor(userA.user.id, schema.experiences).length).toBe(before);
    process.env.CAREEROS_FIXTURE_AI = "1";
    const retry = await callRoute(importExtract as any, { params: { id: r.data.import.id } });
    expect(retry.status).toBe(200);
    expect(retry.data.ai).toBe("succeeded");
    const list = await callRoute(importList as any);
    expect(list.data.imports.length).toBeGreaterThanOrEqual(3);
  });

  it("another user cannot read an import (404)", async () => {
    actAs(userA.token);
    const list = await callRoute(importList as any);
    const id = list.data.imports[0].id;
    actAs(userB.token);
    const r = await callRoute(importGet as any, { params: { id } });
    expect(r.status).toBe(404);
    const r2 = await callRoute(importExtract as any, { params: { id } });
    expect(r2.status).toBe(404);
  });
});
