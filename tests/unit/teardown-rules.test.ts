import { describe, it, expect } from "vitest";
import { enforceSectionRules, teardownToMarkdown, teardownToText } from "@/lib/research/teardown";

const sec = (key: string, over: any = {}) => ({ key, title: key, content: "Some content", sourceIds: [], evidenceIds: [], isHypothetical: false, ...over });

describe("teardown section rules", () => {
  it("always marks metrics, roadmap and 30/60/90 plans as hypothetical", () => {
    for (const k of ["proposed_metrics", "roadmap", "plan_30_60_90", "opportunities", "prioritisation"]) expect(enforceSectionRules(sec(k, { sourceIds: ["s1"] })).section.isHypothetical).toBe(true);
  });
  it("marks observed sections without sources as unverified/hypothetical with a warning", () => {
    const r = enforceSectionRules(sec("pain_points"));
    expect(r.section.isHypothetical).toBe(true);
    expect(r.warning).toMatch(/no source/);
    const ok = enforceSectionRules(sec("target_users", { sourceIds: ["s1"] }));
    expect(ok.section.isHypothetical).toBe(false);
    expect(ok.warning).toBeNull();
  });
  it("exports Markdown and text with source references and hypothesis labels", () => {
    const a = { title: "Widget teardown", subject: "Widget", companyName: "Acme", sections: [sec("target_users", { title: "Target users", sourceIds: ["s1"] }), sec("roadmap", { title: "Roadmap", isHypothetical: true, content: "**Bold** item" })], assumptions: ["A1"], unknowns: ["U1"] };
    const src = [{ id: "s1", title: "Pricing", url: "https://w.example/pricing", publisher: "w.example", publishedAt: null, retrievedAt: "2026-12-08T00:00:00Z" }];
    const md = teardownToMarkdown(a, src);
    expect(md).toContain("# Widget teardown");
    expect(md).toContain("Observed (sourced) · Sources: [1]");
    expect(md).toContain("Hypothesis (not observed)");
    expect(md).toContain("1. Pricing — https://w.example/pricing");
    const txt = teardownToText(a, src);
    expect(txt).toContain("ROADMAP");
    expect(txt).toContain("Bold item");
    expect(txt).not.toContain("**");
  });
});
