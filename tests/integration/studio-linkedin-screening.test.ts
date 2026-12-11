import { describe, it, expect, beforeAll } from "vitest";
import { createTestUser, actAs, callRoute, db, schema } from "../helpers";
import { seedJob, seedExperience, seedEvidence, seedProject } from "./studio-seed";
import { getPreferences } from "@/lib/services/settings";
import { eq } from "drizzle-orm";
import { nowIso } from "@/lib/util";
import { experienceMonths } from "@/lib/profile/rules";
import { GET as liList, POST as liGen } from "@/app/api/linkedin/route";
import { GET as liGet, PATCH as liPatch } from "@/app/api/linkedin/[id]/route";
import { GET as saList, POST as saCreate } from "@/app/api/screening-answers/route";
import { GET as saGet, PATCH as saPatch, DELETE as saDelete } from "@/app/api/screening-answers/[id]/route";
import { POST as saDraft } from "@/app/api/screening-answers/draft/route";
import { GET as fieldValuesRoute } from "@/app/api/field-values/route";

let owner: ReturnType<typeof createTestUser>;
let other: ReturnType<typeof createTestUser>;
let approved: string[];
let draftEv: string;
let jobId: string;

beforeAll(() => {
  owner = createTestUser("Owner");
  other = createTestUser("Other");
  const u = owner.user.id;
  const ex1 = seedExperience(u, { startDate: "2018-01", endDate: "2020-12" });
  const ex2 = seedExperience(u, { employer: "Initech", startDate: "2020-06", endDate: "2022-05" }); // overlaps ex1
  seedExperience(u, { employer: "Draft Co", startDate: "2010-01", endDate: "2015-01", status: "draft" });
  const pr = seedProject(u, { experienceId: ex2, projectStatus: "deployed" });
  approved = [seedEvidence(u, { parentType: "experience", parentId: ex1, claim: "Ran pricing experiments" }), seedEvidence(u, { parentType: "project", parentId: pr, claim: "Launched self-serve onboarding" })];
  draftEv = seedEvidence(u, { parentType: "experience", parentId: ex1, claim: "Draft unverified claim", status: "draft" });
  jobId = seedJob(u);
});

describe("LinkedIn optimiser (FR-29)", () => {
  let id: string;
  it("generates headline, About and per-experience drafts referencing only approved evidence", async () => {
    actAs(owner.token);
    const r = await callRoute(liGen as any, { body: { targetRole: "Group Product Manager" } });
    expect(r.status).toBe(200);
    const a = r.data.artifact;
    id = a.id;
    expect(a.type).toBe("linkedin");
    expect(a.version).toBe(1);
    expect(a.sections.filter((s: any) => s.key.startsWith("headline_")).length).toBeGreaterThanOrEqual(2);
    expect(a.sections.find((s: any) => s.key === "about")).toBeTruthy();
    expect(a.sections.filter((s: any) => s.key.startsWith("experience_"))).toHaveLength(2); // draft experience excluded
    const cited = a.sections.flatMap((s: any) => s.evidenceIds);
    expect(cited.length).toBeGreaterThan(0);
    for (const e of cited) expect(approved).toContain(e);
    expect(cited).not.toContain(draftEv);
    expect(r.data.evidence.every((e: any) => e.status === "approved")).toBe(true);
  });
  it("edits create a new version; list shows versions", async () => {
    actAs(owner.token);
    const p = await callRoute(liPatch as any, { method: "PATCH", params: { id }, body: { sections: [{ key: "about", content: "My edited About." }] } });
    expect(p.data.artifact.version).toBe(2);
    expect(p.data.artifact.parentId).toBe(id);
    expect((await callRoute(liGet as any, { params: { id } })).data.artifact.sections.find((s: any) => s.key === "about").content).not.toBe("My edited About.");
    expect((await callRoute(liList as any)).data.versions.map((v: any) => v.version)).toEqual([2, 1]);
    const m = await callRoute(liGen as any, { body: { mode: "manual" } });
    expect(m.data.artifact).toMatchObject({ version: 3, model: null });
    expect(m.data.artifact.sections.find((s: any) => s.key === "about").content).toBe("[add About text]");
    for (const e of m.data.artifact.sections.flatMap((s: any) => s.evidenceIds)) expect(approved).toContain(e);
    actAs(other.token);
    expect((await callRoute(liGet as any, { params: { id } })).status).toBe(404);
    expect((await callRoute(liGen as any, { body: {} })).status).toBe(400); // other user has no approved facts
  });
});

describe("screening answer library + field values (FR-29)", () => {
  let ansId: string;
  it("CRUD with tags, approved evidence links and optional job", async () => {
    actAs(owner.token);
    const c = await callRoute(saCreate as any, { body: { question: "Why this company?", answer: "Because of the mission.", tags: ["motivation", " motivation ", "general"], evidenceIds: [approved[0]] } });
    expect(c.status).toBe(200);
    ansId = c.data.answer.id;
    expect(c.data.answer.tags).toEqual(["motivation", "general"]);
    expect(c.data.answer.isTemplate).toBe(true);
    expect((await callRoute(saCreate as any, { body: { question: "Q", answer: "A", evidenceIds: [draftEv] } })).status).toBe(400);
    await callRoute(saCreate as any, { body: { question: "Notice period?", answer: "[add notice period]", jobId } });
    const p = await callRoute(saPatch as any, { method: "PATCH", params: { id: ansId }, body: { answer: "Updated answer", jobId } });
    expect(p.data.answer).toMatchObject({ answer: "Updated answer", jobId });
    const byTag = await callRoute(saList as any, { url: "/api/screening-answers?tag=motivation" });
    expect(byTag.data.answers.map((a: any) => a.id)).toEqual([ansId]);
    const search = await callRoute(saList as any, { url: "/api/screening-answers?q=notice" });
    expect(search.data.answers[0].placeholders).toEqual(["[add notice period]"]);
    expect((await callRoute(saDelete as any, { method: "DELETE", params: { id: ansId } })).status).toBe(200);
    expect((await callRoute(saGet as any, { params: { id: ansId } })).status).toBe(404);
  });
  it("AI draft uses approved evidence and keeps missing facts as prompts", async () => {
    actAs(owner.token);
    const d = await callRoute(saDraft as any, { body: { question: "How many years of SQL experience do you have?", jobId } });
    expect(d.status).toBe(200);
    expect(d.data.answer).toContain("[add years of experience");
    expect(d.data.missingFacts.length).toBeGreaterThan(0);
    for (const e of d.data.evidenceIds) expect(approved).toContain(e);
  });
  it("field values come from profile/preferences with Not set (null) when unknown", async () => {
    actAs(owner.token);
    let r = await callRoute(fieldValuesRoute as any);
    const get = (k: string) => r.data.fields.find((f: any) => f.key === k);
    expect(get("full_name").value).toBe("Owner"); // set at account creation
    expect(get("phone").value).toBeNull();
    expect(get("salary_expectation").value).toBeNull();
    expect(get("notice_period").value).toBeNull();
    // 2018-01..2022-05 merged (overlap not double-counted); draft experience excluded
    const expected = experienceMonths([{ startDate: "2018-01", endDate: "2022-05" }]);
    expect(expected.months).toBeGreaterThan(50);
    expect(get("total_experience").value).toBe(`${expected.years} years`);
    expect(get("total_experience").note).toContain(`${expected.months} months`);
    getPreferences(owner.user.id);
    db().update(schema.profiles).set({ fullName: "Ada Lovelace", email: "ada@example.test", city: "London", country: "UK", links: [{ label: "LinkedIn", url: "https://linkedin.com/in/ada" }, { label: "Portfolio", url: "https://ada.dev" }], updatedAt: nowIso() }).where(eq(schema.profiles.userId, owner.user.id)).run();
    db().update(schema.preferences).set({ compensationMin: 120000, compensationCurrency: "GBP", noticePeriod: "1 month", workAuthorisation: [{ country: "UK", status: "Citizen" }] }).where(eq(schema.preferences.userId, owner.user.id)).run();
    r = await callRoute(fieldValuesRoute as any);
    expect(get("full_name").value).toBe("Ada Lovelace");
    expect(get("linkedin").value).toBe("https://linkedin.com/in/ada");
    expect(get("portfolio").value).toBe("https://ada.dev");
    expect(get("city_country").value).toBe("London, UK");
    expect(get("salary_expectation").value).toBe("GBP 120,000");
    expect(get("notice_period").value).toBe("1 month");
    expect(get("work_authorisation").value).toBe("UK: Citizen");
    actAs(other.token);
    const o = await callRoute(fieldValuesRoute as any);
    expect(o.data.fields.find((f: any) => f.key === "full_name").value).toBe("Other");
    expect(o.data.fields.find((f: any) => f.key === "total_experience").value).toBeNull();
    expect((await callRoute(saList as any)).data.answers).toEqual([]);
  });
});
