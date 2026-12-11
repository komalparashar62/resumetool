import { describe, it, expect } from "vitest";
import { redact, findSensitive, redactionSegments, normalizeTerms } from "@/lib/portfolio/redaction";
import { stripStageClaims, ensureOutcomeStated, buildManualSections, artifactToMarkdown, OUTCOME_NOT_MEASURED } from "@/lib/portfolio/sections";

describe("redaction", () => {
  it("is case-insensitive and matches whole words only", () => {
    const t = "Falcon shipped for ACME. The falconry team and Acmeville were unaffected; acme's partner too.";
    const out = redact(t, ["acme", "Falcon"]);
    expect(out).toBe("[REDACTED] shipped for [REDACTED]. The falconry team and Acmeville were unaffected; [REDACTED]'s partner too.");
  });
  it("handles multi-word terms, punctuation and longest match first", () => {
    expect(redact("Project  Falcon and Project Falcon X (C++)", ["Project Falcon", "Project Falcon X", "C++"])).toBe("[REDACTED] and [REDACTED] ([REDACTED])");
  });
  it("builds highlight segments and normalises terms", () => {
    expect(normalizeTerms([" Acme ", "acme", "", "x", "Globex"])).toEqual(["Acme", "Globex"]);
    const seg = redactionSegments("Work at Acme today", ["acme"]);
    expect(seg).toEqual([
      { text: "Work at ", sensitive: false },
      { text: "Acme", sensitive: true },
      { text: " today", sensitive: false },
    ]);
    expect(findSensitive("nothing", [])).toEqual([]);
  });
});

describe("stage claims", () => {
  it("strips claims beyond the claimable stage", () => {
    const r = stripStageClaims("We designed a new flow. It was launched to all users. Feedback was positive.", "design");
    expect(r.text).toBe("We designed a new flow. Feedback was positive.");
    expect(r.removed).toEqual(["It was launched to all users."]);
  });
  it("keeps deployed claims for deployed projects but strips unmeasured metrics", () => {
    const r = stripStageClaims("It was deployed in production. It increased conversion by 12%.", "deployed");
    expect(r.text).toBe("It was deployed in production.");
  });
  it("removes whole bullet lines and does not break decimals", () => {
    const r = stripStageClaims("- Shipped v2.5 to customers.\n- Ran 2.5 weeks of research.", "design");
    expect(r.text).toBe("- Ran 2.5 weeks of research.");
  });
  it("keeps missing outcomes explicit", () => {
    expect(ensureOutcomeStated("", false)).toBe(OUTCOME_NOT_MEASURED);
    expect(ensureOutcomeStated("Handed off to engineering.", false)).toBe("Outcome not measured. Handed off to engineering.");
    expect(ensureOutcomeStated("Reduced time by 10%.", true)).toBe("Reduced time by 10%.");
  });
  it("manual sections use project fields and explicit prompts", () => {
    const s = buildManualSections([{ id: "p1", name: "Falcon", businessProblem: "Slow checkout", projectStatus: "design" }], [{ id: "e1", parentId: "p1", claim: "x" }]);
    expect(s.map((x) => x.key)).toEqual(["problem", "role", "discovery", "decisions", "constraints", "execution", "outcome", "learnings"]);
    expect(s[0].content).toBe("Slow checkout");
    expect(s.find((x) => x.key === "outcome")!.content).toContain(OUTCOME_NOT_MEASURED);
    expect(s.find((x) => x.key === "outcome")!.evidenceIds).toEqual(["e1"]);
    const md = artifactToMarkdown({ type: "presentation_outline", title: "Falcon deck", sections: s.slice(0, 1) }, ["falcon"]);
    expect(md).toBe("# [REDACTED] deck\n\n## Slide 1: Problem\n\n- Slow checkout\n");
  });
});
