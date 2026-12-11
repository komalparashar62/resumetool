import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { createTestUser, actAs, callRoute, db, schema } from "../helpers";
import { seedJob, seedProfile } from "./resume-seed";
import { assembleResume, changeLocale, generateResume, regenerateSection, saveResumeRevision, restoreResumeVersion, reviewClaims, runRecruiterReview, applySuggestions, markResumeReady } from "@/lib/services/resume";
import { isBlockingWarning } from "@/lib/resume/claims";
import { resumeToPlainText } from "@/lib/resume/text";
import { GET as getResume, PUT as putResume } from "@/app/api/resumes/[id]/route";
import { POST as postJobResume, GET as getJobResumes } from "@/app/api/jobs/[id]/resumes/route";
import { POST as applyRoute } from "@/app/api/resumes/[id]/reviews/[reviewId]/apply/route";
import type { RecruiterPerspective } from "@/lib/resume/types";

afterEach(() => {
  delete process.env.CAREEROS_FIXTURE_RESUME_INJECT;
  process.env.CAREEROS_FIXTURE_AI = "1";
});

function setup(job: { countryCode?: string | null; confirmed?: boolean } = { countryCode: "US", confirmed: true }) {
  const { user, token } = createTestUser("Asha Rao");
  const f = seedProfile(user.id);
  const j = seedJob(user.id, { ...job, evSql: f.evSql, evRoadmap: f.evRoadmap });
  return { user, token, ...f, ...j };
}

describe("resume generation (FR-09, FR-10)", () => {
  it.each([
    ["US", "LETTER", "Summary", "Mar 2021 – Present"],
    ["UK", "A4", "Profile", "Mar 2021 – Present"],
    ["IN", "A4", "Summary", "Mar 2021 – Present"],
    ["DE", "A4", "Profile", "03/2021 – Present"],
  ])("generates a grounded %s resume with deterministic structure", async (code, page, summaryLabel, currentDates) => {
    const s = setup({ countryCode: code, confirmed: true });
    const v = await generateResume(s.user.id, s.jobId);
    expect(v.localeCode).toBe(code);
    expect(v.status).toBe("draft");
    expect(v.source).toBe("generated");
    expect(v.model).toBe("test-fixture");
    expect(v.promptVersion).toBe("resume_generate@1");
    expect(v.warnings.find((w) => w.code === "locale_unconfirmed")).toBeUndefined();
    expect(v.warnings.filter(isBlockingWarning)).toEqual([]);
    const rule = db().select().from(schema.localeRules).where(eq(schema.localeRules.id, v.localeRuleId!)).get()!;
    expect(rule.rules.pageSize).toBe(page);
    expect(v.localeRuleVersion).toBe(rule.version);
    // Contact assembled deterministically; no address/photo/DOB fields exist.
    expect(v.content.contact).toEqual({ name: "Asha Rao", email: "asha.rao@example.test", phone: "+44 20 7946 0000", location: "London, United Kingdom", links: [{ label: "LinkedIn", url: "https://linkedin.com/in/asharao" }] });
    const types = v.content.sections.map((x) => x.type);
    expect(types).toEqual(["summary", "skills", "experience", "projects", "education", "certifications"]);
    expect(v.content.sections[0].title).toBe(summaryLabel);
    // Reverse-chronological, actual titles/employers/dates from records.
    const exp = v.content.sections.find((x) => x.type === "experience")!;
    expect(exp.items.map((i) => i.heading)).toEqual(["Senior Product Manager", "Product Analyst"]);
    expect(exp.items[0].subheading).toBe("Acme Ltd · London, UK");
    expect(exp.items[0].dates).toBe(currentDates);
    // Every bullet cites approved evidence; mapped requirements carried through.
    for (const item of exp.items) for (const e of item.entries) expect(e.evidenceIds.length).toBeGreaterThan(0);
    const sqlBullet = exp.items[1].entries.find((e) => e.text.includes("SQL dashboards"))!;
    expect(sqlBullet.evidenceIds).toEqual([s.evSql]);
    expect(sqlBullet.requirementIds).toContain(s.rSql);
    expect(resumeToPlainText(v.content)).not.toContain("tripled");
    expect(v.evidenceIds).toEqual(expect.arrayContaining([s.evSql, s.evRoadmap]));
    expect(v.evidenceRevisionIds.length).toBeGreaterThanOrEqual(2);
    const job = db().select().from(schema.jobs).where(eq(schema.jobs.id, s.jobId)).get()!;
    expect(job.resumeStatus).toBe("succeeded");
    expect(job.status).toBe("preparing");
  });

  it("falls back to GENERIC with a warning when the job location is not confirmed", async () => {
    const s = setup({ countryCode: "US", confirmed: false });
    const v = await generateResume(s.user.id, s.jobId);
    expect(v.localeCode).toBe("GENERIC");
    expect(v.warnings.map((w) => w.message).join(" ")).toContain("Confirm the job location before country-specific export");
  });

  it("flags a fabricated metric from the AI as a blocking unsupported metric", async () => {
    const s = setup();
    process.env.CAREEROS_FIXTURE_RESUME_INJECT = "fake_metric";
    const v = await generateResume(s.user.id, s.jobId);
    const w = v.warnings.find((x) => x.code === "unsupported_metric");
    expect(w).toBeDefined();
    expect(w!.message).toContain("47");
    expect(isBlockingWarning(w!)).toBe(true);
    const entry = v.content.sections.flatMap((x) => x.items.flatMap((i) => i.entries)).find((e) => e.id === w!.entryId)!;
    expect(entry.text).toContain("47%");
  });

  it("does not let a design-stage project claim deployment", async () => {
    const s = setup();
    process.env.CAREEROS_FIXTURE_RESUME_INJECT = "deployment_claim";
    const v = await generateResume(s.user.id, s.jobId);
    const w = v.warnings.find((x) => x.code === "stage_claim");
    expect(w).toBeDefined();
    expect(w!.message).toContain('"design"');
    expect(isBlockingWarning(w!)).toBe(true);
  });

  it("preserves manual edits on section regeneration unless replacements are accepted", async () => {
    const s = setup();
    const v1 = await generateResume(s.user.id, s.jobId);
    const content = structuredClone(v1.content);
    const exp = content.sections.find((x) => x.type === "experience")!;
    const target = exp.items[1].entries[0];
    target.text = "Built SQL dashboards that finance and operations teams used daily.";
    const v2 = saveResumeRevision(s.user.id, v1.id, content);
    expect(v2.parentVersionId).toBe(v1.id);
    expect(v2.source).toBe("manual");
    expect(v2.version).toBe(v1.version + 1);
    const edited = v2.content.sections.find((x) => x.type === "experience")!.items[1].entries.find((e) => e.id === target.id)!;
    expect(edited.manual).toBe(true);
    expect((v2.diff as any).reworded).toHaveLength(1);

    const sectionId = v2.content.sections.find((x) => x.type === "experience")!.id;
    const v3 = await regenerateSection(s.user.id, v2.id, sectionId);
    expect(v3.source).toBe("regenerated");
    const texts3 = resumeToPlainText(v3.content);
    expect(texts3).toContain("used daily");
    expect(texts3.match(/SQL dashboards/g)).toHaveLength(1); // fresh restatement dropped
    expect(v3.warnings.some((w) => w.code === "manual_preserved")).toBe(true);

    const v4 = await regenerateSection(s.user.id, v2.id, sectionId, { replaceManual: true });
    expect(resumeToPlainText(v4.content)).not.toContain("used daily");
    // The original version is untouched.
    const again = db().select().from(schema.resumeVersions).where(eq(schema.resumeVersions.id, v1.id)).get()!;
    expect(resumeToPlainText(again.content)).toBe(resumeToPlainText(v1.content));
  });

  it("keeps submitted versions immutable; restore creates a new draft", async () => {
    const s = setup();
    const v = await generateResume(s.user.id, s.jobId);
    db().update(schema.resumeVersions).set({ status: "submitted" }).where(eq(schema.resumeVersions.id, v.id)).run();
    expect(() => saveResumeRevision(s.user.id, v.id, v.content)).toThrow(/immutable/);
    actAs(s.token);
    const r = await callRoute(putResume as any, { method: "PUT", params: { id: v.id }, body: { content: v.content } });
    expect(r.status).toBe(409);
    const restored = restoreResumeVersion(s.user.id, v.id);
    expect(restored.status).toBe("draft");
    expect(restored.source).toBe("restored");
    expect(restored.parentVersionId).toBe(v.id);
    expect(() => markResumeReady(s.user.id, v.id, "x")).toThrow();
  });

  it("changing locale creates a new draft version", async () => {
    const s = setup();
    const v = await generateResume(s.user.id, s.jobId);
    const v2 = changeLocale(s.user.id, v.id, "DE");
    expect(v2.id).not.toBe(v.id);
    expect(v2.localeCode).toBe("DE");
    expect(v2.source).toBe("locale_change");
    expect(v2.parentVersionId).toBe(v.id);
    expect(v2.status).toBe("draft");
    expect(v2.content.sections.find((x) => x.type === "experience")!.items[0].dates).toBe("03/2021 – Present");
    expect(v2.content.sections[0].title).toBe("Profile");
    const orig = db().select().from(schema.resumeVersions).where(eq(schema.resumeVersions.id, v.id)).get()!;
    expect(orig.localeCode).toBe("US");
  });

  it("assembles a deterministic draft without an AI provider", async () => {
    const s = setup();
    process.env.CAREEROS_FIXTURE_AI = "0";
    await expect(generateResume(s.user.id, s.jobId)).rejects.toMatchObject({ code: "provider_not_configured" });
    expect(db().select().from(schema.jobs).where(eq(schema.jobs.id, s.jobId)).get()!.resumeStatus).toBe("not_started");
    const v = await assembleResume(s.user.id, s.jobId);
    expect(v.model).toBeNull();
    expect(v.promptVersion).toBe("assemble@1");
    const bullets = v.content.sections.filter((x) => x.type === "experience" || x.type === "projects").flatMap((x) => x.items.flatMap((i) => i.entries.map((e) => e.text)));
    expect(bullets).toEqual(expect.arrayContaining(["Led the payments platform roadmap across 3 squads.", "Built SQL dashboards used by finance and operations teams.", "Designed wallet onboarding prototypes and ran usability tests with customers."]));
    expect(v.warnings.filter(isBlockingWarning)).toEqual([]);
    // Claim review still works deterministically without a provider.
    const { claimReview } = await reviewClaims(s.user.id, v.id);
    expect(claimReview.ai).toBeNull();
    expect(claimReview.aiUnavailableReason).toContain("No AI provider");
    // Routes: provider-not-configured state and manual path.
    actAs(s.token);
    const ov = await callRoute(getJobResumes as any, { params: { id: s.jobId } });
    expect(ov.data.ai.configured).toBe(false);
    const gen = await callRoute(postJobResume as any, { params: { id: s.jobId }, body: { mode: "generate" } });
    expect(gen.status).toBe(424);
    const asm = await callRoute(postJobResume as any, { params: { id: s.jobId }, body: { mode: "assemble" } });
    expect(asm.status).toBe(200);
    const bad = await callRoute(postJobResume as any, { params: { id: s.jobId }, body: { mode: "nope" } });
    expect(bad.status).toBe(400);
  });

  it("stores AI claim review results", async () => {
    const s = setup();
    process.env.CAREEROS_FIXTURE_RESUME_INJECT = "fake_metric";
    const v = await generateResume(s.user.id, s.jobId);
    const { claimReview, version } = await reviewClaims(s.user.id, v.id);
    expect(claimReview.ai?.isFixture).toBe(true);
    expect(claimReview.blocking).toBe(true);
    expect(claimReview.ai!.claims.some((c) => c.verdict === "unsupported")).toBe(true);
    expect((version.claimReview as any).reviewedAt).toBeTruthy();
  });

  it("applies recruiter suggestions only after explicit approval and re-checks them", async () => {
    const s = setup();
    const v = await generateResume(s.user.id, s.jobId);
    const review = await runRecruiterReview(s.user.id, v.id);
    const persp = review.perspectives as unknown as RecruiterPerspective[];
    expect(persp.map((p) => p.key)).toEqual(["hr_screening", "hiring_manager", "seniority", "ats"]);
    expect(persp[3].confidence).toBe("deterministic");
    expect(persp[3].checks!.length).toBeGreaterThan(0);
    // Nothing changed yet.
    const count = () => db().select().from(schema.resumeVersions).where(eq(schema.resumeVersions.jobId, s.jobId)).all().length;
    expect(count()).toBe(1);
    const safe = persp[0].edits[0];
    const fake = persp[1].edits[0];
    expect(safe.blockedReason).toBeNull();
    expect(fake.blockedReason).toContain("25");
    const general = persp[2].edits[0];
    expect(general.entryId).toBeNull();

    actAs(s.token);
    const r = await callRoute(applyRoute as any, { params: { id: v.id, reviewId: review.id }, body: { suggestionIds: [safe.id, fake.id, general.id] } });
    expect(r.status).toBe(200);
    expect(r.data.applied).toEqual([safe.id]);
    expect(r.data.rejected.map((x: any) => x.id).sort()).toEqual([fake.id, general.id].sort());
    expect(count()).toBe(2);
    const nv = r.data.version;
    expect(nv.parentVersionId).toBe(v.id);
    expect(resumeToPlainText(nv.content)).toContain(safe.suggestedText);
    expect(resumeToPlainText(nv.content)).not.toContain("25%");
    // Only the fake one left → nothing applicable.
    const r2 = await callRoute(applyRoute as any, { params: { id: v.id, reviewId: review.id }, body: { suggestionIds: [fake.id] } });
    expect(r2.status).toBe(400);
    expect(() => applySuggestions(s.user.id, review.id, [])).toThrow();
  });

  it("denies other users access to resumes (404)", async () => {
    const s = setup();
    const v = await generateResume(s.user.id, s.jobId);
    actAs(s.token);
    expect((await callRoute(getResume as any, { params: { id: v.id } })).status).toBe(200);
    const other = createTestUser("Other");
    actAs(other.token);
    expect((await callRoute(getResume as any, { params: { id: v.id } })).status).toBe(404);
    expect((await callRoute(postJobResume as any, { params: { id: s.jobId }, body: { mode: "assemble" } })).status).toBe(404);
    await expect(generateResume(other.user.id, s.jobId)).rejects.toMatchObject({ status: 404 });
  });

  it("returns detail with cited facts, requirements and keyword coverage", async () => {
    const s = setup();
    const v = await generateResume(s.user.id, s.jobId);
    actAs(s.token);
    const r = await callRoute(getResume as any, { params: { id: v.id } });
    expect(r.status).toBe(200);
    expect(r.data.facts[s.evSql].text).toContain("SQL dashboards");
    expect(r.data.requirements[s.rSql].term).toBe("SQL");
    expect(r.data.keywordCoverage.total).toBe(3);
    expect(r.data.keywordCoverage.terms.find((t: any) => t.term === "SQL").inResume).toBe(true);
    expect(r.data.keywordCoverage.terms.find((t: any) => t.term === "Kubernetes").inResume).toBe(false);
    expect(r.data.rule.verification).toBe("Unverified initial assumption");
  });
});
