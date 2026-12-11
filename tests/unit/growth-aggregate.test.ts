import { describe, it, expect } from "vitest";
import { aggregateSkillGaps, classifyMatch, isTargetRole, type AggJob, type AggMatch, type AggRequirement } from "@/lib/learning/aggregate";

const jobs: AggJob[] = [
  { id: "j1", title: "Senior Data Engineer", companyName: "A", hasAnalysis: true },
  { id: "j2", title: "Data Engineer", companyName: "B", hasAnalysis: true },
  { id: "j3", title: "Backend Developer", companyName: "C", hasAnalysis: true },
  { id: "j4", title: "Data Engineer", companyName: "D", hasAnalysis: false },
];
const reqs: AggRequirement[] = [
  // j1: Spark appears twice (dedup per job; mandatory wins)
  { id: "r1", jobId: "j1", term: "Apache Spark", normalizedTerm: "spark", category: "tool", mandatoryState: "preferred", excluded: false },
  { id: "r2", jobId: "j1", term: "Spark", normalizedTerm: "spark", category: "tool", mandatoryState: "mandatory", excluded: false },
  { id: "r3", jobId: "j1", term: "SQL", normalizedTerm: "sql", category: "skill", mandatoryState: "mandatory", excluded: false },
  { id: "r4", jobId: "j2", term: "Spark", normalizedTerm: "spark", category: "tool", mandatoryState: "preferred", excluded: false },
  { id: "r5", jobId: "j2", term: "SQL", normalizedTerm: "sql", category: "skill", mandatoryState: "mandatory", excluded: false },
  { id: "r6", jobId: "j2", term: "Kafka", normalizedTerm: "kafka", category: "tool", mandatoryState: "mandatory", excluded: true }, // excluded by user
  { id: "r7", jobId: "j3", term: "SQL", normalizedTerm: "sql", category: "skill", mandatoryState: "preferred", excluded: false },
  { id: "r8", jobId: "j3", term: "Own the roadmap", normalizedTerm: "own the roadmap", category: "responsibility", mandatoryState: "mandatory", excluded: false },
  { id: "r9", jobId: "j4", term: "Spark", normalizedTerm: "spark", category: "tool", mandatoryState: "mandatory", excluded: false }, // no analysis
];
const matches: AggMatch[] = [
  { requirementId: "r1", state: "none", gapType: "missing_skill", evidenceIds: [] },
  { requirementId: "r2", state: "none", gapType: "missing_skill", evidenceIds: [] },
  { requirementId: "r3", state: "supported", gapType: null, evidenceIds: ["e1"] },
  { requirementId: "r4", state: "partial", gapType: "missing_documentation", evidenceIds: ["e2"] },
  { requirementId: "r5", state: "none", gapType: "missing_documentation", evidenceIds: [] },
  // r7 has no match row → not_assessed
];

describe("skill-gap aggregation", () => {
  it("classifies matches into covered / documentation gap / skill gap / not assessed", () => {
    expect(classifyMatch({ requirementId: "x", state: "supported", gapType: null, evidenceIds: ["e"] })).toBe("covered");
    expect(classifyMatch({ requirementId: "x", state: "partial", gapType: null, evidenceIds: [] })).toBe("documentation_gap");
    expect(classifyMatch({ requirementId: "x", state: "none", gapType: "missing_documentation", evidenceIds: [] })).toBe("documentation_gap");
    expect(classifyMatch({ requirementId: "x", state: "none", gapType: "missing_skill", evidenceIds: [] })).toBe("skill_gap");
    expect(classifyMatch({ requirementId: "x", state: "unknown", gapType: null, evidenceIds: [] })).toBe("skill_gap");
    expect(classifyMatch(undefined)).toBe("not_assessed");
  });

  it("dedups per job, shows denominators and excludes unanalysed jobs explicitly", () => {
    const r = aggregateSkillGaps(jobs, reqs, matches, { categories: ["tool", "skill"], targetRoles: ["Data Engineer"] });
    expect(r.sample).toEqual({ selectedJobs: 4, analysedJobs: 3, excluded: [{ jobId: "j4", title: "Data Engineer", reason: expect.any(String) }] });
    const spark = r.terms.find((t) => t.key === "spark")!;
    expect(spark.frequency).toBe(2); // j1 counted once despite two requirements
    expect(spark.sampleSize).toBe(3);
    expect(spark.frequencyPct).toBe(66.7);
    expect(spark.mandatory).toBe(1);
    expect(spark.preferred).toBe(1);
    expect(spark.skillGap).toBe(1);
    expect(spark.documentationGap).toBe(1);
    expect(spark.gapType).toBe("skill_gap");
    // score = j1 mandatory 3 × boost 1.5 + j2 preferred 1 × 1.5
    expect(spark.score).toBe(6);
    const sql = r.terms.find((t) => t.key === "sql")!;
    expect(sql.frequency).toBe(3);
    expect(sql.covered).toBe(1);
    expect(sql.documentationGap).toBe(1);
    expect(sql.notAssessed).toBe(1);
    expect(sql.gapType).toBe("documentation_gap");
    expect(sql.score).toBe(4.5); // only j2 is a gap: mandatory 3 × 1.5
    expect(r.terms.find((t) => t.key === "kafka")).toBeUndefined();
    expect(r.terms.find((t) => t.key === "own the roadmap")).toBeUndefined(); // category filtered
    expect(r.terms[0].key).toBe("spark");
    expect(r.method).toContain("÷ 3 analysed jobs");
  });

  it("is reproducible regardless of input order", () => {
    const a = aggregateSkillGaps(jobs, reqs, matches, { categories: null, targetRoles: ["data engineer"] });
    const b = aggregateSkillGaps([...jobs].reverse(), [...reqs].reverse(), [...matches].reverse(), { categories: null, targetRoles: ["data engineer"] });
    expect(JSON.stringify(b.terms.map((t) => ({ ...t, jobs: [...t.jobs].sort((x, y) => x.jobId.localeCompare(y.jobId)) })))).toBe(JSON.stringify(a.terms.map((t) => ({ ...t, jobs: [...t.jobs].sort((x, y) => x.jobId.localeCompare(y.jobId)) }))));
  });

  it("mandatory filter and empty samples", () => {
    const m = aggregateSkillGaps(jobs, reqs, matches, { categories: null, mandatory: "mandatory" });
    expect(m.terms.find((t) => t.key === "sql")!.frequency).toBe(2);
    const empty = aggregateSkillGaps([], [], []);
    expect(empty.sample.analysedJobs).toBe(0);
    expect(empty.terms).toEqual([]);
  });

  it("target role matching", () => {
    expect(isTargetRole("Senior Data Engineer", ["Data Engineer"])).toBe(true);
    expect(isTargetRole("Backend Developer", ["Data Engineer"])).toBe(false);
  });
});
