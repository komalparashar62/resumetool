import { describe, it, expect } from "vitest";
import { createTestUser, actAs, callRoute } from "../helpers";
import { seedJob, seedProfile } from "./resume-seed";
import { generateResume, getLocaleRule, markLocaleRuleReviewed, revertLocaleRule, saveLocaleRule } from "@/lib/services/resume";
import { GET as listRoute, POST as saveRoute } from "@/app/api/locale-rules/route";
import { POST as reviewRoute } from "@/app/api/locale-rules/[id]/review/route";
import { POST as revertRoute } from "@/app/api/locale-rules/revert/route";
import { POST as localeRoute } from "@/app/api/resumes/[id]/locale/route";

describe("locale rules (FR-10)", () => {
  it("lists system defaults as unverified initial assumptions", async () => {
    const { token } = createTestUser();
    actAs(token);
    const r = await callRoute(listRoute as any);
    expect(r.status).toBe(200);
    const codes = r.data.locales.map((l: any) => l.code);
    expect(codes).toEqual(expect.arrayContaining(["US", "UK", "CA", "DE", "AE", "SG", "AU", "IN", "NL", "GENERIC"]));
    const us = r.data.locales.find((l: any) => l.code === "US");
    expect(us.effective.rules.pageSize).toBe("LETTER");
    expect(us.verification).toBe("Unverified initial assumption");
    expect(us.isUserVersion).toBe(false);
  });

  it("editing creates a new user-owned version; resumes keep the rule version they used", async () => {
    const { user, token } = createTestUser();
    const f = seedProfile(user.id);
    const j = seedJob(user.id, { countryCode: "UK", confirmed: true, evSql: f.evSql });
    const v1 = await generateResume(user.id, j.jobId);
    const sys = getLocaleRule(user.id, "UK");
    expect(sys.userId).toBeNull();
    actAs(token);
    const rules = { ...sys.rules, sectionLabels: { ...sys.rules.sectionLabels, experience: "Work History" } };
    const saved = await callRoute(saveRoute as any, { body: { code: "UK", rules, sources: [{ title: "GOV.UK", url: "https://www.gov.uk/", reviewedAt: "2026-11-01" }] } });
    expect(saved.status).toBe(200);
    expect(saved.data.rule.userId).toBe(user.id);
    expect(saved.data.rule.version).toBe(sys.version + 1);
    expect(saved.data.rule.verificationStatus).toBe("unverified");
    expect(getLocaleRule(user.id, "UK").id).toBe(saved.data.rule.id);
    // Another user still gets the system default.
    const other = createTestUser();
    expect(getLocaleRule(other.user.id, "UK").id).toBe(sys.id);
    // Existing version keeps its rule version; a locale change picks up the new labels.
    expect(v1.localeRuleVersion).toBe(sys.version);
    const r = await callRoute(localeRoute as any, { params: { id: v1.id }, body: { localeCode: "UK" } });
    expect(r.status).toBe(200);
    expect(r.data.version.localeRuleVersion).toBe(sys.version + 1);
    expect(r.data.version.content.sections.find((s: any) => s.type === "experience").title).toBe("Work History");
    // Mark reviewed with a date.
    const rev = await callRoute(reviewRoute as any, { params: { id: saved.data.rule.id }, body: { reviewedAt: "2026-12-01" } });
    expect(rev.data.rule.verificationStatus).toBe("user_reviewed");
    expect(rev.data.rule.reviewedAt).toBe("2026-12-01");
    // Revert to system default.
    const rv = await callRoute(revertRoute as any, { body: { code: "UK" } });
    expect(rv.data.rule.id).toBe(sys.id);
  });

  it("requires a deliberate acknowledgement for photo/personal-data overrides", () => {
    const { user } = createTestUser();
    const sys = getLocaleRule(user.id, "AE");
    const rules = { ...sys.rules, photo: "optional" as const, personalData: { ...sys.rules.personalData, nationality: "optional" as const } };
    expect(() => saveLocaleRule(user.id, { code: "AE", rules, sources: [] })).toThrow(/explicit confirmation/);
    const r = saveLocaleRule(user.id, { code: "AE", rules, sources: [], acknowledgePersonalDataOverride: true });
    expect(r.warnings[0]).toContain("Personal-data override");
    expect(r.rule.rules.photo).toBe("optional");
  });

  it("reviewing a system default copies it into a user version; invalid input is rejected", async () => {
    const { user, token } = createTestUser();
    const sys = getLocaleRule(user.id, "IN");
    const r = markLocaleRuleReviewed(user.id, sys.id, null);
    expect(r.userId).toBe(user.id);
    expect(r.verificationStatus).toBe("user_reviewed");
    expect(getLocaleRule(user.id, "IN").id).toBe(r.id);
    expect(revertLocaleRule(user.id, "IN").id).toBe(sys.id);
    actAs(token);
    const bad = await callRoute(saveRoute as any, { body: { code: "IN", rules: { ...sys.rules, pageSize: "A3" }, sources: [] } });
    expect(bad.status).toBe(400);
    // Another user's rule id is not reviewable.
    const other = createTestUser();
    const mine = saveLocaleRule(user.id, { code: "NL", rules: getLocaleRule(user.id, "NL").rules, sources: [] });
    actAs(other.token);
    expect((await callRoute(reviewRoute as any, { params: { id: mine.rule.id }, body: {} })).status).toBe(404);
  });

  it("unknown codes fall back to GENERIC", () => {
    const { user } = createTestUser();
    expect(getLocaleRule(user.id, "ZZ").code).toBe("GENERIC");
  });
});
