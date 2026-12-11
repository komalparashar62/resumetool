import { describe, it, expect } from "vitest";
import { computeFit, recommend, dedupeRequirements, type ScoredRequirement } from "@/lib/scoring/fit";
import { computeKeywordCoverage, containsTerm, normalizeTerm } from "@/lib/scoring/keywords";
import { locateQuote, buildSegments } from "@/lib/scoring/spans";
import { experienceMonths, maxClaimableStage, exceedsClaimableStage } from "@/lib/profile/rules";

const r = (id: string, mandatoryState: any, state: any, extra: Partial<ScoredRequirement> = {}): ScoredRequirement => ({ id, dedupKey: id, mandatoryState, state, ...extra });

describe("FR-07 job fit", () => {
  it("matches the PRD worked example: 10.5/14 = 75%", () => {
    const f = computeFit([r("a", "mandatory", "supported"), r("b", "mandatory", "supported"), r("c", "mandatory", "supported"), r("d", "mandatory", "partial"), r("e", "preferred", "none"), r("f", "preferred", "none")]);
    expect(f.earned).toBe(10.5);
    expect(f.assessedWeight).toBe(14);
    expect(f.fit).toBe(75);
    expect(f.assessmentCoverage).toBe(100);
  });
  it("excludes unknown from fit but reports coverage and low confidence", () => {
    const f = computeFit([r("a", "mandatory", "supported"), r("b", "mandatory", "unknown"), r("c", "preferred", "unknown")]);
    expect(f.fit).toBe(100);
    expect(f.assessmentCoverage).toBe(42.9);
    expect(f.lowConfidence).toBe(true);
    expect(f.unknown).toEqual(["b", "c"]);
  });
  it("returns null fit when nothing is assessable", () => {
    expect(computeFit([r("a", "mandatory", "unknown")]).fit).toBeNull();
    expect(computeFit([]).fit).toBeNull();
  });
  it("scores contradicted as 0 and flags it", () => {
    const f = computeFit([r("a", "mandatory", "contradicted"), r("b", "mandatory", "supported")]);
    expect(f.fit).toBe(50);
    expect(f.contradicted).toEqual(["a"]);
  });
  it("deduplicates equivalent requirements so repeats do not inflate scores", () => {
    const f = computeFit([r("a", "preferred", "supported", { dedupKey: "sql" }), r("b", "mandatory", "supported", { dedupKey: "sql" }), r("c", "mandatory", "none")]);
    expect(dedupeRequirements([r("a", "preferred", "supported", { dedupKey: "sql" }), r("b", "mandatory", "none", { dedupKey: "sql" })])).toHaveLength(1);
    expect(f.totalWeight).toBe(6);
    expect(f.fit).toBe(50);
  });
  it("is reproducible for identical inputs", () => {
    const reqs = [r("a", "mandatory", "partial"), r("b", "unclear", "supported")];
    expect(computeFit(reqs)).toEqual(computeFit(reqs));
  });
  it("applies the critical multiplier", () => {
    const cfg = { weights: { mandatory: 3, preferred: 1, unclear: 1 }, criticalMultiplier: 2, thresholds: { strong: 75, stretch: 50, coverageWarning: 70 } };
    expect(computeFit([r("a", "mandatory", "none", { critical: true }), r("b", "mandatory", "supported")], cfg).fit).toBe(33.3);
  });
});

describe("FR-08 recommendation", () => {
  const strong = computeFit([r("a", "mandatory", "supported")]);
  it("a hard blocker overrides a high fit score", () => {
    expect(recommend(strong, [{ state: "does_not_meet", nonNegotiable: true }]).recommendation).toBe("Check eligibility before applying");
  });
  it("unknown hard condition → verify", () => {
    expect(recommend(strong, [{ state: "unknown", nonNegotiable: true }]).recommendation).toBe("Verify requirements");
  });
  it("thresholds", () => {
    expect(recommend(strong, []).recommendation).toBe("Strong alignment");
    expect(recommend(computeFit([r("a", "mandatory", "partial"), r("b", "mandatory", "supported"), r("c", "preferred", "none")]), []).recommendation).toBe("Potential stretch");
    expect(recommend(computeFit([r("a", "mandatory", "none")]), []).recommendation).toBe("Lower alignment");
    expect(recommend(computeFit([r("a", "mandatory", "supported"), r("b", "mandatory", "unknown")]), []).recommendation).toBe("Verify requirements");
  });
});

describe("keyword coverage", () => {
  it("counts unique relevant terms with breakdown", () => {
    const k = computeKeywordCoverage(
      [
        { term: "SQL", mandatoryState: "mandatory", category: "skill" },
        { term: "sql", mandatoryState: "preferred", category: "skill" },
        { term: "REST APIs", mandatoryState: "preferred", category: "skill" },
        { term: "Own the roadmap", mandatoryState: "mandatory", category: "responsibility" },
      ],
      "Built REST APIs and dashboards.",
    );
    expect(k.total).toBe(2);
    expect(k.matched).toBe(1);
    expect(k.percent).toBe(50);
    expect(k.mandatory).toEqual({ matched: 0, total: 1 });
  });
  it("matches whole words only", () => {
    expect(containsTerm(normalizeTerm("javascript developer"), "Java")).toBe(false);
    expect(containsTerm(normalizeTerm("C++ and C#"), "C#")).toBe(true);
  });
});

describe("spans", () => {
  it("locates quotes exactly and tolerates whitespace/case", () => {
    const t = "Requirements:\n  5+ years   of Product Management experience.";
    const s = locateQuote(t, "5+ years of product management")!;
    expect(t.slice(s.start, s.end)).toBe("5+ years   of Product Management");
    expect(locateQuote(t, "not in text")).toBeNull();
  });
  it("builds non-overlapping segments that preserve the text", () => {
    const t = "Python and SQL skills";
    const segs = buildSegments(t, [
      { start: 0, end: 10, ids: ["a"], priorityKey: 1, state: "none" },
      { start: 7, end: 14, ids: ["b"], priorityKey: 2, state: "supported" },
    ]);
    expect(segs.map((s) => s.text).join("")).toBe(t);
    const overlap = segs.find((s) => s.text === "and")!;
    expect(overlap.spans!.ids).toEqual(["a", "b"]);
    expect(overlap.spans!.state).toBe("supported");
  });
});

describe("profile rules", () => {
  it("does not double count overlapping roles", () => {
    const r = experienceMonths(
      [
        { startDate: "2020-01", endDate: "2021-12" },
        { startDate: "2021-01", endDate: "2022-12" },
        { startDate: null, endDate: "2019-01" },
      ],
      new Date("2026-01-01"),
    );
    expect(r.months).toBe(36);
    expect(r.excluded).toBe(1);
  });
  it("design projects cannot claim deployed outcomes without approved evidence", () => {
    expect(maxClaimableStage("design", [])).toBe("design");
    expect(exceedsClaimableStage("Launched the platform to 200 users", "design")).toBe(true);
    expect(maxClaimableStage("design", [{ outcomeStage: "deployed", status: "approved" }])).toBe("deployed");
    expect(maxClaimableStage("design", [{ outcomeStage: "deployed", status: "draft" }])).toBe("design");
    expect(exceedsClaimableStage("Designed the workflow", "design")).toBe(false);
  });
});
