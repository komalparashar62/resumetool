import { describe, it, expect, beforeAll } from "vitest";
import { createTestUser, actAs, callRoute } from "../helpers";
import { seedProject, seedEvidence } from "./studio-seed";
import { updateUserSettings, getPreferences } from "@/lib/services/settings";
import { GET as listRoute, POST as genRoute } from "@/app/api/portfolio/route";
import { GET as getRoute, PATCH as patchRoute } from "@/app/api/portfolio/[id]/route";
import { PUT as termsRoute, POST as approveRoute } from "@/app/api/portfolio/[id]/redaction/route";
import { GET as exportRoute } from "@/app/api/portfolio/[id]/export/route";

let owner: ReturnType<typeof createTestUser>;
let other: ReturnType<typeof createTestUser>;
let designProject: string;
let draftProject: string;
let ev: string;

beforeAll(() => {
  owner = createTestUser("Owner");
  other = createTestUser("Other");
  getPreferences(owner.user.id);
  updateUserSettings(owner.user.id, { sensitiveTerms: ["Globex"] });
  designProject = seedProject(owner.user.id, { name: "Project Falcon", projectStatus: "design", confidentiality: "confidential", businessProblem: "Globex merchants abandoned checkout" });
  draftProject = seedProject(owner.user.id, { name: "Draft Project", status: "draft" });
  ev = seedEvidence(owner.user.id, { parentType: "project", parentId: designProject, claim: "Interviewed 20 Globex merchants" });
});

describe("portfolio studio (FR-21)", () => {
  let artifactId: string;

  it("only accepts approved projects", async () => {
    actAs(owner.token);
    const r = await callRoute(genRoute as any, { body: { projectIds: [draftProject], type: "case_study" } });
    expect(r.status).toBe(400);
  });

  it("generates all sections with evidence links, preserves product status and keeps missing outcomes explicit", async () => {
    actAs(owner.token);
    const r = await callRoute(genRoute as any, { body: { projectIds: [designProject], type: "case_study" } });
    expect(r.status).toBe(200);
    const a = r.data.artifact;
    artifactId = a.id;
    expect(a.sections.map((s: any) => s.key)).toEqual(["problem", "role", "discovery", "decisions", "constraints", "execution", "outcome", "learnings"]);
    expect(a.sections.flatMap((s: any) => s.evidenceIds)).toContain(ev);
    const all = a.sections.map((s: any) => s.content).join("\n");
    expect(all).not.toMatch(/launched/i); // design-stage project: deployment claim stripped
    expect(a.warnings.some((w: string) => w.includes("beyond the project's status"))).toBe(true);
    expect(a.sections.find((s: any) => s.key === "outcome").content).toMatch(/^Outcome not measured\./);
    expect(a.sensitiveTerms).toEqual(["Globex", "Project Falcon"]);
    expect(a.redactionApproved).toBe(false);
    expect(a.model).toBe("test-fixture");
    expect(r.data.sensitiveMatchCount).toBeGreaterThan(0);
  });

  it("blocks export until the redacted version is approved, then excludes confidential terms", async () => {
    actAs(owner.token);
    const blocked = await callRoute(exportRoute as any, { params: { id: artifactId }, url: "/api/portfolio/x/export?format=md" });
    expect(blocked.status).toBe(409);
    const ok = await callRoute(approveRoute as any, { params: { id: artifactId }, body: { approved: true } });
    expect(ok.data.artifact.redactionApproved).toBe(true);
    const md = await callRoute(exportRoute as any, { params: { id: artifactId }, url: "/api/portfolio/x/export?format=md" });
    expect(md.status).toBe(200);
    expect(md.data).toContain("[REDACTED]");
    expect(md.data).not.toMatch(/falcon|globex/i);
    const docx = await callRoute(exportRoute as any, { params: { id: artifactId }, url: "/api/portfolio/x/export?format=docx" });
    expect(docx.status).toBe(200);
    expect((docx.data as Buffer).subarray(0, 2).toString("latin1")).toBe("PK");
    const pdf = await callRoute(exportRoute as any, { params: { id: artifactId }, url: "/api/portfolio/x/export?format=pdf" });
    expect(pdf.status).toBe(200);
    expect((pdf.data as Buffer).subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });

  it("changing terms or editing resets approval; edits create a new version", async () => {
    actAs(owner.token);
    const t = await callRoute(termsRoute as any, { method: "PUT", params: { id: artifactId }, body: { sensitiveTerms: ["Globex", "Project Falcon", "merchants"] } });
    expect(t.data.artifact.redactionApproved).toBe(false);
    expect((await callRoute(exportRoute as any, { params: { id: artifactId }, url: "/api/portfolio/x/export?format=md" })).status).toBe(409);
    await callRoute(approveRoute as any, { params: { id: artifactId }, body: { approved: true } });
    const p = await callRoute(patchRoute as any, { method: "PATCH", params: { id: artifactId }, body: { sections: [{ key: "learnings", content: "Prototype testing early saved time. It was shipped to production." }] } });
    expect(p.status).toBe(200);
    expect(p.data.artifact.version).toBe(2);
    expect(p.data.artifact.parentId).toBe(artifactId);
    expect(p.data.artifact.redactionApproved).toBe(false);
    expect(p.data.artifact.warnings.some((w: string) => w.includes("claims more than the project status"))).toBe(true);
    expect(p.data.history).toHaveLength(2);
    const orig = await callRoute(getRoute as any, { params: { id: artifactId } });
    expect(orig.data.artifact.sections.find((s: any) => s.key === "learnings").content).toBe("[add learnings]");
  });

  it("manual mode builds sections from project fields without AI; presentation outline exports as slides", async () => {
    actAs(owner.token);
    const prev = process.env.CAREEROS_FIXTURE_AI;
    process.env.CAREEROS_FIXTURE_AI = "0";
    try {
      const ai = await callRoute(genRoute as any, { body: { projectIds: [designProject], type: "case_study" } });
      expect(ai.status).toBe(424);
      const r = await callRoute(genRoute as any, { body: { projectIds: [designProject], type: "presentation_outline", mode: "manual" } });
      expect(r.status).toBe(200);
      expect(r.data.artifact.model).toBeNull();
      expect(r.data.artifact.sections[0].content).toBe("Globex merchants abandoned checkout");
      await callRoute(approveRoute as any, { params: { id: r.data.artifact.id }, body: { approved: true } });
      const md = await callRoute(exportRoute as any, { params: { id: r.data.artifact.id }, url: "/api/portfolio/x/export?format=md" });
      expect(md.data).toContain("## Slide 1: Problem");
      expect(md.data).toContain("- [REDACTED] merchants abandoned checkout");
    } finally {
      process.env.CAREEROS_FIXTURE_AI = prev;
    }
    const list = await callRoute(listRoute as any);
    expect(list.data.items).toHaveLength(2);
    expect(list.data.projects.map((p: any) => p.id)).toEqual([designProject]);
    expect(list.data.projects[0].claimableStage).toBe("design");
  });

  it("returns 404 to other users", async () => {
    actAs(other.token);
    expect((await callRoute(getRoute as any, { params: { id: artifactId } })).status).toBe(404);
    expect((await callRoute(approveRoute as any, { params: { id: artifactId }, body: { approved: true } })).status).toBe(404);
    expect((await callRoute(exportRoute as any, { params: { id: artifactId } })).status).toBe(404);
    expect((await callRoute(genRoute as any, { body: { projectIds: [designProject], type: "case_study" } })).status).toBe(400);
  });
});
