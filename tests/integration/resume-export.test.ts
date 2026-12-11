import { describe, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { createTestUser, actAs, callRoute, db, schema } from "../helpers";
import { seedJob, seedProfile } from "./resume-seed";
import { exportResume, generateResume, markResumeReady, saveResumeRevision, validateResume, renderAndCheck, getLocaleRule } from "@/lib/services/resume";
import { extractDocxText, extractPdfText } from "@/lib/services/resume/render";
import { readUserFile } from "@/lib/files";
import { updateUserSettings } from "@/lib/services/settings";
import { GET as download } from "@/app/api/exports/[id]/download/route";
import { POST as exportRoute } from "@/app/api/resumes/[id]/export/route";
import { GET as renderRoute } from "@/app/api/resumes/[id]/render/route";
import { DELETE as deleteRoute } from "@/app/api/resumes/[id]/route";
import type { ResumeValidation } from "@/lib/resume/types";

async function setup(code = "UK") {
  const { user, token } = createTestUser("Asha Rao");
  const f = seedProfile(user.id);
  const j = seedJob(user.id, { countryCode: code, confirmed: true, evSql: f.evSql });
  const v = await generateResume(user.id, j.jobId);
  return { user, token, v, ...f, ...j };
}

const statusOf = (v: ResumeValidation, format: string, key: string) => v.formats.find((f) => f.format === format)!.checks.find((c) => c.key === key)?.status;

describe("ATS validation and export (FR-11)", () => {
  it("renders real PDF/DOCX/TXT files whose extraction checks all pass for a normal resume", async () => {
    const s = await setup("US");
    const { validation, version } = await validateResume(s.user.id, s.v.id);
    for (const f of validation.formats) {
      for (const c of f.checks) expect({ format: f.format, key: c.key, status: c.status, detail: c.detail }).toMatchObject({ status: "pass" });
    }
    expect(validation.formats.find((f) => f.format === "pdf")!.pageCount).toBe(1);
    expect(validation.passed).toBe(true);
    expect(version.status).toBe("validated");

    const pdf = await exportResume(s.user.id, s.v.id, "pdf", { mode: "validated" });
    expect(pdf.export.validated).toBe(true);
    expect(pdf.export.filename).toBe("Asha-Rao_Globex_Lead-Product-Manager_US.pdf");
    expect(pdf.export.localeRuleVersion).toBe(s.v.localeRuleVersion);
    const buf = readUserFile(pdf.export.filePath);
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(buf.length).toBe(pdf.export.size);
    const text = (await extractPdfText(buf)).text;
    expect(text).toContain("Asha Rao");
    expect(text).toContain("asha.rao@example.test");
    expect(text.indexOf("Experience")).toBeLessThan(text.indexOf("Education"));
    // PDF page size follows the locale (US Letter = 612 x 792pt)
    expect(buf.toString("latin1")).toMatch(/\/MediaBox \[0 0 612 792\]/);

    const docx = await exportResume(s.user.id, s.v.id, "docx", { mode: "validated" });
    const dtext = await extractDocxText(readUserFile(docx.export.filePath));
    expect(dtext).toContain("Led the payments platform roadmap across 3 squads.");
    expect(dtext).toContain("+44 20 7946 0000");
    const txt = await exportResume(s.user.id, s.v.id, "txt", { mode: "validated" });
    expect(readUserFile(txt.export.filePath).toString("utf8")).toContain("EXPERIENCE");

    // Ready directly from validated
    expect(markResumeReady(s.user.id, s.v.id).status).toBe("ready");
  });

  it("uses A4 for UK and applies the filename template from settings", async () => {
    const s = await setup("UK");
    updateUserSettings(s.user.id, { exportFilenameTemplate: "CV {name} {locale} {version}" });
    const r = await exportResume(s.user.id, s.v.id, "pdf");
    expect(r.export.filename).toBe("CV_Asha-Rao_UK_v1_DRAFT.pdf");
    expect(r.export.validated).toBe(false);
    expect(readUserFile(r.export.filePath).toString("latin1")).toMatch(/\/MediaBox \[0 0 595\.2\d* 841\.8\d*\]/);
  });

  it("reports overflow and missing characters, blocks validated export but allows a labelled draft", async () => {
    const s = await setup("UK");
    const content = structuredClone(s.v.content);
    const exp = content.sections.find((x) => x.type === "experience")!;
    exp.items[0].entries[0].text = `Led the payments platform roadmap across 3 squads ${"x".repeat(220)} 支付平台.`;
    const long = saveResumeRevision(s.user.id, s.v.id, content);
    const { validation, version } = await validateResume(s.user.id, long.id);
    expect(statusOf(validation, "pdf", "overflow")).toBe("fail");
    expect(statusOf(validation, "pdf", "missing_characters")).toBe("fail");
    expect(validation.formats.find((f) => f.format === "pdf")!.checks.find((c) => c.key === "missing_characters")!.detail).toContain("支");
    expect(validation.passed).toBe(false);
    expect(validation.criticalFailures.length).toBeGreaterThan(0);
    expect(version.status).toBe("draft");

    await expect(exportResume(s.user.id, long.id, "pdf", { mode: "validated" })).rejects.toMatchObject({ code: "validation_failed", status: 409 });
    actAs(s.token);
    const blocked = await callRoute(exportRoute as any, { params: { id: long.id }, body: { format: "pdf", mode: "validated" } });
    expect(blocked.status).toBe(409);
    expect(blocked.data.error.details.criticalFailures.length).toBeGreaterThan(0);
    const draft = await callRoute(exportRoute as any, { params: { id: long.id }, body: { format: "pdf", mode: "draft" } });
    expect(draft.status).toBe(200);
    expect(draft.data.export.validated).toBe(false);
    expect(draft.data.export.filename).toMatch(/_DRAFT\.pdf$/);
    // Ready needs a typed manual exception when not validated
    expect(() => markResumeReady(s.user.id, long.id)).toThrow(/manual-exception/);
    const ready = markResumeReady(s.user.id, long.id, "Employer portal accepts this layout");
    expect(ready.status).toBe("ready");
    expect(ready.manualException).toBe("Employer portal accepts this layout");
  });

  it("flags too many pages for the locale and blocks validated export on unsupported claims", async () => {
    const s = await setup("US");
    const rule = getLocaleRule(s.user.id, "US");
    const content = structuredClone(s.v.content);
    const exp = content.sections.find((x) => x.type === "experience")!;
    const ev = exp.items[0].entries[0].evidenceIds;
    for (let i = 0; i < 160; i++) exp.items[0].entries.push({ id: `e_long${i}`, text: `Led the payments platform roadmap across 3 squads, iteration ${String.fromCharCode(97 + (i % 26))}.`, evidenceIds: ev, requirementIds: [] });
    const { validation } = await renderAndCheck(content, rule.rules, "pdf").then((r) => ({ validation: r.validation }));
    expect(validation.pageCount!).toBeGreaterThan(3);
    expect(validation.checks.find((c) => c.key === "page_count")!.status).toBe("fail");

    const c2 = structuredClone(s.v.content);
    c2.sections.find((x) => x.type === "experience")!.items[1].entries[0].text = "Built SQL dashboards used by 40 finance and operations teams.";
    const bad = saveResumeRevision(s.user.id, s.v.id, c2);
    expect(bad.warnings.some((w) => w.code === "unsupported_metric")).toBe(true);
    const { validation: v2 } = await validateResume(s.user.id, bad.id);
    expect(v2.blockingClaims.some((b) => b.code === "unsupported_metric")).toBe(true);
    expect(v2.passed).toBe(false);
    await expect(exportResume(s.user.id, bad.id, "docx", { mode: "validated" })).rejects.toMatchObject({ code: "validation_failed" });
    const d = await exportResume(s.user.id, bad.id, "docx", { mode: "draft" });
    expect(d.export.validated).toBe(false);
  });

  it("checks export download ownership (other user gets 404)", async () => {
    const s = await setup("UK");
    const r = await exportResume(s.user.id, s.v.id, "pdf");
    actAs(s.token);
    const ok = await callRoute(download as any, { params: { id: r.export.id } });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("application/pdf");
    expect(ok.headers.get("content-disposition")).toContain(r.export.filename);
    const other = createTestUser("Other");
    actAs(other.token);
    expect((await callRoute(download as any, { params: { id: r.export.id } })).status).toBe(404);
    expect((await callRoute(renderRoute as any, { params: { id: s.v.id }, url: "/api/x?format=pdf" })).status).toBe(404);
    expect((await callRoute(exportRoute as any, { params: { id: s.v.id }, body: { format: "pdf" } })).status).toBe(404);
    actAs(null);
    expect((await callRoute(download as any, { params: { id: r.export.id } })).status).toBe(401);
  });

  it("previews without saving and validates request bodies", async () => {
    const s = await setup("UK");
    actAs(s.token);
    const r = await callRoute(renderRoute as any, { params: { id: s.v.id }, url: "/api/x?format=pdf" });
    expect(r.status).toBe(200);
    expect(Buffer.isBuffer(r.data)).toBe(true);
    expect(db().select().from(schema.resumeExports).where(eq(schema.resumeExports.userId, s.user.id)).all()).toHaveLength(0);
    expect((await callRoute(exportRoute as any, { params: { id: s.v.id }, body: { format: "rtf" } })).status).toBe(400);
  });

  it("deletes a version and its files only with confirmation", async () => {
    const s = await setup("UK");
    await exportResume(s.user.id, s.v.id, "txt");
    actAs(s.token);
    const noConfirm = await callRoute(deleteRoute as any, { method: "DELETE", params: { id: s.v.id }, body: { confirm: false } });
    expect(noConfirm.status).toBe(409);
    expect(noConfirm.data.error.details.impact.exports).toBe(1);
    const yes = await callRoute(deleteRoute as any, { method: "DELETE", params: { id: s.v.id }, body: { confirm: true } });
    expect(yes.status).toBe(200);
    expect(db().select().from(schema.resumeVersions).where(eq(schema.resumeVersions.id, s.v.id)).get()).toBeUndefined();
    expect(db().select().from(schema.resumeExports).where(eq(schema.resumeExports.userId, s.user.id)).all()).toHaveLength(0);
  });
});
