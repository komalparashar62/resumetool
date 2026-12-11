import { describe, it, expect } from "vitest";
import { averageRubric, turnAverage, validateRubric, deterministicImprovements, latestAttempts, isRepeatQuestion, judgementViolations, RUBRIC_DIMENSIONS } from "@/lib/mock/rubric";
import type { RubricScore } from "@/lib/db/schema";

const rub = (scores: number[]): RubricScore[] => RUBRIC_DIMENSIONS.map((d, i) => ({ dimension: d, score: scores[i], reason: `r ${d}`, improvement: `improve ${d} ${scores[i]}` }));

describe("mock rubric averaging", () => {
  it("averages per dimension across questions and overall in code", () => {
    const a = averageRubric([rub([5, 4, 3, 2, 1, 3]), rub([4, 4, 4, 4, 2, 2])]);
    expect(a.dimensions.relevance).toEqual({ average: 4.5, count: 2 });
    expect(a.dimensions.evidence).toEqual({ average: 1.5, count: 2 });
    expect(a.overall).toBe(3.2); // (4.5+4+3.5+3+1.5+2.5)/6 = 3.1666…
    expect(a.evaluatedCount).toBe(2);
  });
  it("ignores invalid scores and handles no data", () => {
    const bad = rub([5, 5, 5, 5, 5, 5]).map((r, i) => (i === 0 ? { ...r, score: 7 } : r));
    expect(averageRubric([bad]).dimensions.relevance).toEqual({ average: null, count: 0 });
    expect(averageRubric([])).toMatchObject({ overall: null, evaluatedCount: 0 });
    expect(turnAverage(rub([1, 2, 3, 4, 5, 3]))).toBe(3);
  });
  it("validates rubric completeness", () => {
    expect(validateRubric(rub([1, 2, 3, 4, 5, 3]))).toEqual([]);
    const errs = validateRubric(rub([1, 2, 3, 4, 5, 3.5]).slice(1));
    expect(errs).toContain("missing dimension relevance");
    expect(errs.some((e) => e.includes("integer"))).toBe(true);
  });
  it("picks improvements from the weakest dimensions", () => {
    const imp = deterministicImprovements([rub([5, 5, 5, 5, 1, 2])], 2);
    expect(imp).toEqual([
      { dimension: "evidence", text: "improve evidence 1" },
      { dimension: "product_thinking", text: "improve product_thinking 2" },
    ]);
  });
  it("latest attempts, repeats and judgement filter", () => {
    const l = latestAttempts([{ idx: 0, attempt: 1 }, { idx: 0, attempt: 2 }, { idx: 1, attempt: 1 }]);
    expect(l).toEqual([{ idx: 0, attempt: 2 }, { idx: 1, attempt: 1 }]);
    expect(isRepeatQuestion("Tell me about yourself!", ["tell me about   yourself"])).toBe(true);
    expect(judgementViolations(["You seem nervous", "Add a metric", "Your probability of being hired is high"])).toHaveLength(2);
  });
});
