import { describe, it, expect, beforeAll } from "vitest";
import { eq } from "drizzle-orm";
import { createTestUser, actAs, callRoute, db, schema } from "../helpers";
import { POST as createType, GET as listType } from "@/app/api/profile/[type]/route";
import { GET as getType, PATCH as patchType, DELETE as deleteType } from "@/app/api/profile/[type]/[id]/route";
import { GET as impactType } from "@/app/api/profile/[type]/[id]/impact/route";
import { POST as createEvidence, GET as listEvidence } from "@/app/api/evidence/route";
import { GET as getEvidence, PATCH as patchEvidence, DELETE as deleteEvidence } from "@/app/api/evidence/[id]/route";
import { POST as attach, GET as download } from "@/app/api/evidence/[id]/attachment/route";
import { POST as review } from "@/app/api/profile/review/route";
import { GET as overview, PATCH as patchPersonal } from "@/app/api/profile/route";
import { POST as createStory } from "@/app/api/stories/route";
import { loadApprovedContext } from "@/lib/services/context";
import { newId, nowIso } from "@/lib/util";

let A: ReturnType<typeof createTestUser>;
let B: ReturnType<typeof createTestUser>;
beforeAll(() => {
  A = createTestUser("Evidence A");
  B = createTestUser("Evidence B");
});

async function approve(type: string, id: string) {
  return callRoute(review as any, { body: { action: "approve", items: [{ type, id }] } });
}

function insertResume(userId: string, evidenceIds: string[], status: string) {
  const id = newId();
  db()
    .insert(schema.resumeVersions)
    .values({ id, userId, version: 1, name: `Resume ${status}`, status, content: { contact: { name: "x", email: null, phone: null, location: null, links: [] }, sections: [] } as any, evidenceIds, createdAt: nowIso(), updatedAt: nowIso() })
    .run();
  return id;
}
const resume = (id: string) => db().select().from(schema.resumeVersions).where(eq(schema.resumeVersions.id, id)).get()!;

describe("FR-02 evidence integrity", () => {
  let projectId: string;
  it("a design-stage project cannot get deployed/measured evidence approved", async () => {
    actAs(A.token);
    const p = await callRoute(createType as any, { params: { type: "projects" }, body: { name: "CCMS", projectStatus: "design", confidentiality: "confidential", skillNames: ["Workflow design"], domains: ["banking technology"] } });
    expect(p.status).toBe(200);
    projectId = p.data.item.id;
    expect(p.data.item.status).toBe("draft");
    await approve("projects", projectId);
    const e = await callRoute(createEvidence as any, { body: { parentType: "project", parentId: projectId, claim: "Rolled out the case workflow to all branches", outcomeStage: "deployed", contribution: "team" } });
    expect(e.status).toBe(200);
    const r = await approve("evidence", e.data.item.id);
    expect(r.data.succeeded).toBe(0);
    expect(r.data.results[0].errors[0]).toMatch(/status is "design".*outcome stage is "deployed"/);
    // Claim text alone asserting a launch is also blocked.
    const e2 = await callRoute(createEvidence as any, { body: { parentType: "project", parentId: projectId, claim: "Launched the new case portal" } });
    const r2 = await approve("evidence", e2.data.item.id);
    expect(r2.data.results[0].errors[0]).toMatch(/claim text asserts a "deployed" outcome/);
    // Design-stage evidence is fine.
    const e3 = await callRoute(createEvidence as any, { body: { parentType: "project", parentId: projectId, claim: "Designed the case-routing workflow with operations leads", outcomeStage: "design", contribution: "individual" } });
    expect((await approve("evidence", e3.data.item.id)).data.succeeded).toBe(1);
    // Separate approved documentary evidence (a fact with an attachment) raises the claimable stage.
    const fact = await callRoute(createEvidence as any, { body: { kind: "fact", parentType: "project", parentId: projectId, claim: "Go-live sign-off for branch rollout", outcomeStage: "deployed" } });
    const f = new FormData();
    f.append("file", new File([new TextEncoder().encode("Go-live sign-off memo")], "signoff.txt", { type: "text/plain" }));
    const att = await callRoute(attach as any, { params: { id: fact.data.item.id }, form: f });
    expect(att.status).toBe(200);
    expect(att.data.evidence.attachmentDocumentId).toBe(att.data.documentId);
    const doc = db().select().from(schema.documents).where(eq(schema.documents.id, att.data.documentId)).get()!;
    expect(doc.category).toBe("evidence");
    expect(doc.evidenceId).toBe(fact.data.item.id);
    const dl = await callRoute(download as any, { params: { id: fact.data.item.id } });
    expect(Buffer.from(dl.data).toString()).toBe("Go-live sign-off memo");
    expect((await approve("evidence", fact.data.item.id)).data.succeeded).toBe(1);
    expect((await approve("evidence", e.data.item.id)).data.succeeded).toBe(1);
    // But "measured" is still beyond the claimable stage.
    const e4 = await callRoute(createEvidence as any, { body: { parentType: "project", parentId: projectId, claim: "Reduced case handling time", outcomeStage: "measured", metricName: "handling time", metricValue: "20", metricUnit: "%" } });
    expect((await approve("evidence", e4.data.item.id)).data.results[0].errors[0]).toMatch(/measured/);
  });

  it("metrics without a confirmed value stay draft; team vs individual contribution is preserved", async () => {
    actAs(A.token);
    const e = await callRoute(createEvidence as any, { body: { claim: "Improved reconciliation accuracy", metricName: "accuracy", metricValue: "unknown", contribution: "team" } });
    const r = await approve("evidence", e.data.item.id);
    expect(r.data.succeeded).toBe(0);
    expect(r.data.results[0].errors.join(" ")).toMatch(/no confirmed value/);
    const g = await callRoute(getEvidence as any, { params: { id: e.data.item.id } });
    expect(g.data.item.status).toBe("draft");
    expect(g.data.item.contribution).toBe("team");
    expect(g.data.approvalBlockers.length).toBe(1);
    const fixed = await callRoute(patchEvidence as any, { method: "PATCH", params: { id: e.data.item.id }, body: { metricValue: "12" } });
    expect(fixed.data.item.contribution).toBe("team");
    expect((await approve("evidence", e.data.item.id)).data.succeeded).toBe(1);
  });

  it("editing approved evidence bumps the revision, records it, and marks dependent drafts stale (submitted snapshots untouched)", async () => {
    actAs(A.token);
    const e = await callRoute(createEvidence as any, { body: { claim: "Wrote the API specification for partner onboarding", contribution: "individual" } });
    const id = e.data.item.id;
    await approve("evidence", id);
    const draftResume = insertResume(A.user.id, [id], "draft");
    const submitted = insertResume(A.user.id, [id], "submitted");
    const story = await callRoute(createStory as any, { body: { title: "API spec", evidenceIds: [id] } });
    const p = await callRoute(patchEvidence as any, { method: "PATCH", params: { id }, body: { claim: "Wrote the API specification for partner onboarding (v2)" } });
    expect(p.status).toBe(200);
    expect(p.data.item.revision).toBe(2);
    expect(p.data.item.status).toBe("approved");
    const g = await callRoute(getEvidence as any, { params: { id } });
    expect(g.data.revisions.map((r: any) => r.revision)).toEqual([2, 1]);
    expect(g.data.revisions[1].snapshot.claim).toBe("Wrote the API specification for partner onboarding");
    expect(resume(draftResume).stale).toBe(true);
    expect(resume(submitted).stale).toBe(false);
    const s = db().select().from(schema.stories).where(eq(schema.stories.id, story.data.item.id)).get()!;
    expect(s.stale).toBe(true);
  });

  it("editing approved evidence into an invalid state returns it to draft", async () => {
    actAs(A.token);
    const e = await callRoute(createEvidence as any, { body: { parentType: "project", parentId: projectId, claim: "Mapped the case lifecycle", outcomeStage: "design" } });
    await approve("evidence", e.data.item.id);
    const p = await callRoute(patchEvidence as any, { method: "PATCH", params: { id: e.data.item.id }, body: { outcomeStage: "measured" } });
    expect(p.data.item.status).toBe("draft");
    expect(p.data.warnings[0]).toMatch(/Returned to draft/);
  });

  it("deleting a parent shows impact first, then invalidates and unlinks dependent evidence", async () => {
    actAs(A.token);
    const x = await callRoute(createType as any, { params: { type: "experiences" }, body: { employer: "Gamma Corp", title: "Business Analyst", startDate: "2015-01", endDate: "2016-12", employmentType: "full_time" } });
    const expId = x.data.item.id;
    await approve("experiences", expId);
    const ev = await callRoute(createEvidence as any, { body: { parentType: "experience", parentId: expId, claim: "Documented 40 business processes", metricName: "processes", metricValue: "40", contribution: "individual" } });
    await approve("evidence", ev.data.item.id);
    const draftResume = insertResume(A.user.id, [ev.data.item.id], "draft");
    const submitted = insertResume(A.user.id, [ev.data.item.id], "submitted");
    const imp = await callRoute(impactType as any, { params: { type: "experiences", id: expId } });
    expect(imp.data.impact.dependentEvidence.length).toBe(1);
    expect(imp.data.impact.resumes).toEqual({ total: 2, submitted: 1 });
    expect(imp.data.impact.message).toMatch(/submitted resume snapshot\(s\) stay unchanged/);
    const d = await callRoute(deleteType as any, { method: "DELETE", params: { type: "experiences", id: expId } });
    expect(d.status).toBe(200);
    const row = db().select().from(schema.evidence).where(eq(schema.evidence.id, ev.data.item.id)).get()!;
    expect(row.parentId).toBeNull();
    expect(row.invalidatedReason).toMatch(/Gamma Corp/);
    expect(loadApprovedContext(A.user.id).evidence.some((e) => e.id === row.id)).toBe(false);
    expect(resume(draftResume).stale).toBe(true);
    expect(resume(submitted).stale).toBe(false);
    expect(resume(submitted).evidenceIds).toEqual([ev.data.item.id]);
    // Invalidated evidence cannot be approved until re-linked.
    await callRoute(review as any, { body: { action: "restore", items: [{ type: "evidence", id: row.id }] } });
    const r = await approve("evidence", row.id);
    expect(r.data.results[0].errors[0]).toMatch(/invalidated/);
    const relinked = await callRoute(patchEvidence as any, { method: "PATCH", params: { id: row.id }, body: { parentType: "general" } });
    expect(relinked.data.item.invalidatedReason).toBeNull();
    expect((await approve("evidence", row.id)).data.succeeded).toBe(1);
  });

  it("deleting evidence itself and archiving work", async () => {
    actAs(A.token);
    const e = await callRoute(createEvidence as any, { body: { claim: "Temporary claim" } });
    await callRoute(review as any, { body: { action: "archive", items: [{ type: "evidence", id: e.data.item.id }] } });
    const list = await callRoute(listEvidence as any, { url: "/api/evidence" });
    expect(list.data.items.some((x: any) => x.id === e.data.item.id)).toBe(false);
    const d = await callRoute(deleteEvidence as any, { method: "DELETE", params: { id: e.data.item.id } });
    expect(d.status).toBe(200);
    expect((await callRoute(getEvidence as any, { params: { id: e.data.item.id } })).status).toBe(404);
  });

  it("calculates total experience without double counting overlapping roles and reports missing dates", async () => {
    const C = createTestUser("Math");
    actAs(C.token);
    const mk = async (body: any) => {
      const r = await callRoute(createType as any, { params: { type: "experiences" }, body });
      await approve("experiences", r.data.item.id);
      return r.data.item.id;
    };
    await mk({ employer: "One", title: "PM", startDate: "2018-01", endDate: "2019-12" }); // 24 months
    await mk({ employer: "Two", title: "Advisor", startDate: "2019-01", endDate: "2020-12", employmentType: "part_time" }); // concurrent for 12 months → +12, not +24
    await mk({ employer: "Three", title: "Consultant", startDate: null, endDate: "2021-01" }); // excluded
    const o = await callRoute(overview as any);
    expect(o.status).toBe(200);
    expect(o.data.experience.approved.months).toBe(36);
    expect(o.data.experience.approved.years).toBe(3);
    expect(o.data.experience.approved.excluded).toBe(1);
    expect(o.data.experience.approved.excludedRecords[0].employer).toBe("Three");
    expect(o.data.counts.experiences).toBe(3);
  });

  it("validates input and references", async () => {
    actAs(A.token);
    const bad = await callRoute(createType as any, { params: { type: "experiences" }, body: { employer: "", title: "x" } });
    expect(bad.status).toBe(400);
    const badDate = await callRoute(createType as any, { params: { type: "experiences" }, body: { employer: "E", title: "T", startDate: "March last year" } });
    expect(badDate.status).toBe(400);
    const badType = await callRoute(listType as any, { params: { type: "users" } });
    expect(badType.status).toBe(404);
    const badParent = await callRoute(createEvidence as any, { body: { parentType: "project", parentId: "nope", claim: "x" } });
    expect(badParent.status).toBe(400);
    const pers = await callRoute(patchPersonal as any, { method: "PATCH", body: { fullName: "Jordan Example", email: "jordan@example.test", links: [{ label: "LinkedIn", url: "https://linkedin.example/jordan" }] } });
    expect(pers.status).toBe(200);
    expect(pers.data.personal.links.length).toBe(1);
    const badLink = await callRoute(patchPersonal as any, { method: "PATCH", body: { links: [{ label: "x", url: "javascript:alert(1)" }] } });
    expect(badLink.status).toBe(400);
  });

  it("another user gets 404 for every record route", async () => {
    actAs(A.token);
    const ev = await callRoute(createEvidence as any, { body: { claim: "Private claim" } });
    actAs(B.token);
    expect((await callRoute(getType as any, { params: { type: "projects", id: projectId } })).status).toBe(404);
    expect((await callRoute(patchType as any, { method: "PATCH", params: { type: "projects", id: projectId }, body: { name: "Hacked" } })).status).toBe(404);
    expect((await callRoute(deleteType as any, { method: "DELETE", params: { type: "projects", id: projectId } })).status).toBe(404);
    expect((await callRoute(impactType as any, { params: { type: "projects", id: projectId } })).status).toBe(404);
    expect((await callRoute(getEvidence as any, { params: { id: ev.data.item.id } })).status).toBe(404);
    expect((await callRoute(patchEvidence as any, { method: "PATCH", params: { id: ev.data.item.id }, body: { claim: "x" } })).status).toBe(404);
    expect((await callRoute(download as any, { params: { id: ev.data.item.id } })).status).toBe(404);
    const r = await callRoute(review as any, { body: { action: "approve", items: [{ type: "evidence", id: ev.data.item.id }] } });
    expect(r.data.succeeded).toBe(0);
    // Cannot attach evidence under another user's project.
    const x = await callRoute(createEvidence as any, { body: { parentType: "project", parentId: projectId, claim: "x" } });
    expect(x.status).toBe(400);
    const list = await callRoute(listEvidence as any, { url: "/api/evidence" });
    expect(list.data.items.length).toBe(0);
    actAs(null);
    expect((await callRoute(listEvidence as any, { url: "/api/evidence" })).status).toBe(401);
  });
});
