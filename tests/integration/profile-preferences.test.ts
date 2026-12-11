import { describe, it, expect, beforeAll } from "vitest";
import { createTestUser, actAs, callRoute } from "../helpers";
import { GET as getPrefs, PUT as putPrefs } from "@/app/api/preferences/route";
import { POST as onboardingDone } from "@/app/api/preferences/onboarding/route";
import { GET as exportProfile } from "@/app/api/profile/export/route";
import { POST as seedProjects } from "@/app/api/profile/seed-projects/route";
import { POST as createType } from "@/app/api/profile/[type]/route";
import { PATCH as patchPersonal } from "@/app/api/profile/route";
import { POST as createEvidence } from "@/app/api/evidence/route";
import { POST as review } from "@/app/api/profile/review/route";
import { profileCompleteness, pendingApprovals } from "@/lib/services/profile";

let A: ReturnType<typeof createTestUser>;
let B: ReturnType<typeof createTestUser>;
beforeAll(() => {
  A = createTestUser("Prefs A");
  B = createTestUser("Prefs B");
});

describe("FR-04 preferences", () => {
  it("defaults to unknown (nothing inferred) and round-trips every field", async () => {
    actAs(A.token);
    const g = await callRoute(getPrefs as any);
    expect(g.status).toBe(200);
    expect(g.data.preferences.workAuthorisation).toEqual([]);
    expect(g.data.preferences.countries).toEqual([]);
    expect(g.data.preferences.workModel).toBeNull();
    const input = {
      targetRoles: ["Senior Product Manager", "Technical Product Manager"],
      industries: ["Banking technology", "Logistics"],
      countries: ["AE", "UK"],
      languages: ["English", "Hindi"],
      compensationMin: 250000,
      compensationCurrency: "aed",
      compensationNotes: "Base only",
      workAuthorisation: [
        { country: "AE", status: "Needs sponsorship" },
        { country: "UK", status: "Unknown" },
      ],
      noticePeriod: "60 days",
      workModel: "hybrid",
      relocationPriorities: "Schools, commute",
      timezone: "Asia/Dubai",
    };
    const p = await callRoute(putPrefs as any, { method: "PUT", body: input });
    expect(p.status).toBe(200);
    const g2 = await callRoute(getPrefs as any);
    expect(g2.data.preferences).toMatchObject({ ...input, compensationCurrency: "AED" });
    // Partial update leaves other fields; null clears to unknown.
    await callRoute(putPrefs as any, { method: "PUT", body: { workModel: null } });
    const g3 = await callRoute(getPrefs as any);
    expect(g3.data.preferences.workModel).toBeNull();
    expect(g3.data.preferences.targetRoles).toEqual(input.targetRoles);
    const bad = await callRoute(putPrefs as any, { method: "PUT", body: { compensationCurrency: "dollars" } });
    expect(bad.status).toBe(400);
    const bad2 = await callRoute(putPrefs as any, { method: "PUT", body: { workModel: "sometimes" } });
    expect(bad2.status).toBe(400);
    actAs(B.token);
    expect((await callRoute(getPrefs as any)).data.preferences.targetRoles).toEqual([]);
  });

  it("completes onboarding", async () => {
    actAs(A.token);
    const r = await callRoute(onboardingDone as any, { body: {} });
    expect(r.data.preferences.onboardingCompletedAt).toBeTruthy();
  });
});

describe("profile completeness, pending approvals, seeds and export", () => {
  it("seeds suggested project names as name-only drafts without assumed status or dates", async () => {
    actAs(A.token);
    const r = await callRoute(seedProjects as any, { body: {} });
    expect(r.status).toBe(200);
    expect(r.data.created.map((p: any) => p.name)).toEqual(["DLMS", "D2i", "CORE", "CCMS", "Colorplast website"]);
    for (const p of r.data.created) {
      expect(p.status).toBe("draft");
      expect(p.projectStatus).toBeNull();
      expect(p.startDate).toBeNull();
      expect(p.endDate).toBeNull();
      expect(p.businessProblem).toBeNull();
    }
    const again = await callRoute(seedProjects as any, { body: {} });
    expect(again.data.created.length).toBe(0);
    const arbitrary = await callRoute(seedProjects as any, { body: { names: ["Made up"] } });
    expect(arbitrary.data.created.length).toBe(0);
  });

  it("computes completeness and pending approvals deterministically", async () => {
    actAs(A.token);
    const c0 = profileCompleteness(A.user.id);
    expect(c0.percent).toBe(33); // account name/email + preferences
    expect(c0.missing).toContain("At least one approved experience");
    expect(pendingApprovals(A.user.id).byType.projects).toBe(5);
    await callRoute(patchPersonal as any, { method: "PATCH", body: { fullName: "Alex Example", email: "alex@example.test" } });
    const exp = await callRoute(createType as any, { params: { type: "experiences" }, body: { employer: "Acme", title: "PM", startDate: "2020-01", isCurrent: true } });
    const sk = await callRoute(createType as any, { params: { type: "skills" }, body: { name: "SQL", category: "technical", proficiency: "Advanced" } });
    const ed = await callRoute(createType as any, { params: { type: "education" }, body: { institution: "Example University", degree: "BSc" } });
    const ev = await callRoute(createEvidence as any, { body: { claim: "Wrote SQL reports for finance", contribution: "individual" } });
    expect(pendingApprovals(A.user.id).count).toBe(9);
    await callRoute(review as any, {
      body: {
        action: "approve",
        items: [
          { type: "experiences", id: exp.data.item.id },
          { type: "skills", id: sk.data.item.id },
          { type: "education", id: ed.data.item.id },
          { type: "evidence", id: ev.data.item.id },
        ],
      },
    });
    const c1 = profileCompleteness(A.user.id);
    expect(c1).toEqual({ percent: 100, missing: [] });
    expect(pendingApprovals(A.user.id)).toEqual({ count: 5, byType: { experiences: 0, education: 0, certifications: 0, skills: 0, projects: 5, evidence: 0, stories: 0 } });
  });

  it("exports all profile data as a JSON download, scoped to the user", async () => {
    actAs(A.token);
    const r = await callRoute(exportProfile as any);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toMatch(/attachment; filename="careeros-profile-\d{4}-\d{2}-\d{2}\.json"/);
    expect(r.headers.get("cache-control")).toMatch(/no-store/);
    expect(r.headers.get("content-type")).toMatch(/application\/json/);
    const data = r.data;
    expect(data.format).toBe("careeros-profile-export");
    expect(data.personal.fullName).toBe("Alex Example");
    expect(data.projects.length).toBe(5);
    expect(data.experiences.length).toBe(1);
    expect(data.evidence.length).toBe(1);
    expect(data.evidenceRevisions.length).toBe(1);
    expect(data.preferences.targetRoles.length).toBe(2);
    expect(data.skills[0].proficiency).toBe("Advanced");
    actAs(B.token);
    const rb = await callRoute(exportProfile as any);
    expect(rb.data.projects.length).toBe(0);
    expect(rb.data.personal.fullName).toBe("Prefs B");
    actAs(null);
    expect((await callRoute(exportProfile as any)).status).toBe(401);
  });
});
