import { describe, it, expect } from "vitest";
import { buildPrepSchedule, mergePrepTasks, addDays } from "@/lib/interview/schedule";
import { normalizeQuestions, buildRevisionSummary, NEEDS_EVIDENCE_GAP, RESEARCH_UNAVAILABLE_GAP, questionAliasErrors } from "@/lib/interview/validate";

const base = { today: "2026-12-08", hoursPerDay: null, defaultDays: 7, gaps: ["SQL", "Pricing strategy"], rounds: [{ id: "r1", name: "Hiring manager", type: "hiring_manager", reported: true }], hasResearch: true };

describe("buildPrepSchedule", () => {
  it("uses the default sequence when the interview date is unknown", () => {
    const r = buildPrepSchedule({ ...base, interviewDate: null });
    expect(r.dateKnown).toBe(false);
    expect(r.days).toBe(7);
    expect(r.tasks.every((t) => t.dueDate === null)).toBe(true);
    const cats = new Set(r.tasks.map((t) => t.category));
    for (const c of ["company_research", "story_review", "case", "metrics", "readiness"]) expect(cats.has(c as any)).toBe(true);
    const ready = r.tasks.find((t) => t.taskKey === "readiness")!;
    expect(ready.dayIndex).toBe(6);
    expect(Math.max(...r.tasks.map((t) => t.dayIndex))).toBe(6);
    expect(r.notes.join(" ")).toMatch(/date unknown/i);
  });

  it("respects a configurable default number of days", () => {
    const r = buildPrepSchedule({ ...base, interviewDate: null, defaultDays: 3 });
    expect(r.days).toBe(3);
    expect(r.tasks.find((t) => t.taskKey === "readiness")!.dayIndex).toBe(2);
  });

  it("schedules real due dates ending the day before a known interview", () => {
    const r = buildPrepSchedule({ ...base, interviewDate: "2026-12-18" });
    expect(r.dateKnown).toBe(true);
    expect(r.days).toBe(10);
    expect(r.compressed).toBe(false);
    expect(r.startDate).toBe("2026-12-08");
    const ready = r.tasks.find((t) => t.taskKey === "readiness")!;
    expect(ready.dueDate).toBe("2026-12-17");
    expect(r.tasks.every((t) => t.dueDate! >= "2026-12-08" && t.dueDate! < "2026-12-18")).toBe(true);
  });

  it("caps the window for far-away interviews", () => {
    const r = buildPrepSchedule({ ...base, interviewDate: addDays("2026-12-08", 40) });
    expect(r.days).toBe(14);
    expect(r.startDate).toBe(addDays("2026-12-08", 26));
  });

  it("compresses when the interview is soon", () => {
    const r = buildPrepSchedule({ ...base, interviewDate: "2026-12-10", gaps: ["a", "b", "c", "d"] });
    expect(r.days).toBe(2);
    expect(r.compressed).toBe(true);
    expect(r.tasks.filter((t) => t.taskKey.startsWith("gap:")).length).toBe(2);
    expect(r.tasks.find((t) => t.taskKey === "readiness")!.dueDate).toBe("2026-12-09");
    const today = buildPrepSchedule({ ...base, interviewDate: "2026-12-08" });
    expect(today.days).toBe(1);
    expect(today.tasks.every((t) => t.dueDate === "2026-12-08")).toBe(true);
  });

  it("trims optional tasks to fit limited hours per day", () => {
    const full = buildPrepSchedule({ ...base, interviewDate: "2026-12-11" });
    const limited = buildPrepSchedule({ ...base, interviewDate: "2026-12-11", hoursPerDay: 1 });
    expect(limited.tasks.length).toBeLessThan(full.tasks.length);
    expect(limited.compressed).toBe(true);
    expect(limited.tasks.map((t) => t.taskKey)).toEqual(expect.arrayContaining(["company_research", "story_review", "case:product", "metrics", "readiness"]));
  });

  it("produces stable task keys and marks reported vs inferred rounds", () => {
    const a = buildPrepSchedule({ ...base, interviewDate: null });
    const b = buildPrepSchedule({ ...base, interviewDate: "2026-12-20" });
    expect(a.tasks.map((t) => t.taskKey).sort()).toEqual(b.tasks.map((t) => t.taskKey).sort());
    const round = a.tasks.find((t) => t.taskKey === "round:r1")!;
    expect(round.isInferred).toBe(false);
    const inferred = buildPrepSchedule({ ...base, interviewDate: null, rounds: [{ id: "x", name: "Panel", type: "panel", reported: false }] });
    expect(inferred.tasks.find((t) => t.taskKey === "round:x")!.isInferred).toBe(true);
    const noResearch = buildPrepSchedule({ ...base, interviewDate: null, hasResearch: false });
    expect(noResearch.tasks.find((t) => t.taskKey === "company_research")!.title).toMatch(/unavailable/);
  });
});

describe("mergePrepTasks", () => {
  it("keeps completion, manual tasks and completed obsolete tasks; removes only obsolete open plan tasks", () => {
    const next = buildPrepSchedule({ ...base, interviewDate: null, gaps: ["SQL"] }).tasks;
    const existing = [
      { id: "1", taskKey: "story_review", completedAt: "2026-12-01T00:00:00Z", origin: "plan" },
      { id: "2", taskKey: "manual:2", completedAt: null, origin: "manual" },
      { id: "3", taskKey: "gap:old-topic", completedAt: null, origin: "plan" },
      { id: "4", taskKey: "gap:done-topic", completedAt: "2026-12-02T00:00:00Z", origin: "plan" },
      { id: "5", taskKey: "mock:1", completedAt: null, origin: "mock" },
    ];
    const m = mergePrepTasks(existing, next);
    expect(m.update.find((u) => u.id === "1")).toMatchObject({ completedAt: "2026-12-01T00:00:00Z" });
    expect(m.keepIds.sort()).toEqual(["2", "4", "5"]);
    expect(m.removeIds).toEqual(["3"]);
    expect(m.create.some((t) => t.taskKey === "story_review")).toBe(false);
    expect(m.create.length + m.update.length).toBe(next.length);
  });
});

describe("interview question validation", () => {
  const known = { evidence: new Set(["EV1"]), stories: new Set(["ST1"]), findings: new Set(["F1"]) };
  const q = (over: Partial<Parameters<typeof normalizeQuestions>[0][number]>) => ({ round: null, category: "behavioural", question: "Q?", intent: null, evidence: [], stories: [], findings: [], answer_outline: "Outline", followups: [], rubric: [], gaps: [], is_hypothetical: false, ...over });

  it("rejects unknown aliases", () => {
    expect(questionAliasErrors([q({ evidence: ["EV9"], stories: ["ST1"], findings: ["F7"] })], known)).toEqual(["unknown evidence id EV9", "unknown finding id F7"]);
  });
  it("converts personalised answers without evidence into a follow-up gap and withholds the outline", () => {
    const [a, b, c] = normalizeQuestions([q({ question: "A?", evidence: ["EV1"] }), q({ question: "B?" }), q({ question: "C?", is_hypothetical: true })], known, { hasResearch: true });
    expect(a.needsEvidence).toBe(false);
    expect(a.answerOutline).toBe("Outline");
    expect(b.needsEvidence).toBe(true);
    expect(b.answerOutline).toBeNull();
    expect(b.gaps[0]).toBe(NEEDS_EVIDENCE_GAP);
    expect(c.needsEvidence).toBe(false);
  });
  it("flags company-specific questions when research is unavailable and marks research-backed ones as reported", () => {
    const [noRes] = normalizeQuestions([q({ category: "company_specific", is_hypothetical: true, findings: ["F1"] })], known, { hasResearch: false });
    expect(noRes.gaps).toContain(RESEARCH_UNAVAILABLE_GAP);
    expect(noRes.basis).toBe("inferred");
    const [withRes] = normalizeQuestions([q({ category: "company_specific", is_hypothetical: true, findings: ["F1"] })], known, { hasResearch: true });
    expect(withRes.basis).toBe("reported");
    expect(withRes.findingAliases).toEqual(["F1"]);
  });
  it("builds a revision summary with real completion counts", () => {
    const s = buildRevisionSummary(
      [{ question: "a", gaps: ["SQL", NEEDS_EVIDENCE_GAP], storyIds: ["s1"], evidenceIds: [], userAnswer: null, status: "needs_evidence" }],
      [{ completedAt: "x", title: "t1", dueDate: null }, { completedAt: null, title: "t2", dueDate: "2026-12-01" }],
      "2026-12-08",
    );
    expect(s.focusGaps).toEqual(["SQL"]);
    expect(s.completionPercent).toBe(50);
    expect(s.overdueTasks).toEqual(["t2"]);
    expect(s.questionsNeedingEvidence).toBe(1);
  });
});
