import { describe, it, expect } from "vitest";
import {
  readability,
  normalizePartialDate,
  stripInventedNumbers,
  stripImpliedLaunch,
  guardSuggestion,
  isConfirmedMetricValue,
  miningTopicKey,
  verifyExtractedItem,
  metricInText,
  evidenceHasResult,
  stageExceeds,
  classifyGapDeterministic,
  formatMonths,
} from "@/lib/services/profile/pure";
import { handlers } from "@/lib/ai/fixtures/profile";
import { ProfileExtractSchema } from "@/lib/services/profile/import";
import { MiningQuestionsSchema, MiningPhrasingSchema } from "@/lib/services/profile/mining";
import { StoryDraftSchema } from "@/lib/services/profile/stories";

describe("profile pure helpers", () => {
  it("detects unreadable text", () => {
    expect(readability("").readable).toBe(false);
    expect(readability("   \n  ").readable).toBe(false);
    expect(readability("Page 1").readable).toBe(false);
    expect(readability("Senior product manager with experience in banking technology and integrations. ".repeat(4)).readable).toBe(true);
  });

  it("normalises partial dates and rejects garbage", () => {
    expect(normalizePartialDate("2020-1")).toBe("2020-01");
    expect(normalizePartialDate("2020/03/5")).toBe("2020-03-05");
    expect(normalizePartialDate("2019")).toBe("2019");
    expect(normalizePartialDate("Present")).toBeNull();
    expect(normalizePartialDate("2020-13")).toBeNull();
    expect(normalizePartialDate("last spring")).toBeNull();
  });

  it("strips numbers that are not in the user's answer", () => {
    const r = stripInventedNumbers("Cut entry time for 3 teams by 40% across 1,200 forms", "We helped 3 teams with 1200 forms");
    expect(r.text).toContain("3 teams");
    expect(r.text).toContain("1,200");
    expect(r.text).not.toContain("40%");
    expect(r.removed).toEqual(["40%"]);
    expect(stripInventedNumbers("Saved thousands of hours", "saved time").removed).toEqual(["thousands"]);
  });

  it("never implies a launch the user did not state", () => {
    expect(stripImpliedLaunch("Built the module. Launched to all users.", "I built the module").text).toBe("Built the module.");
    expect(stripImpliedLaunch("Launched the module.", "We launched it in March").text).toBe("Launched the module.");
    const g = guardSuggestion("Rolled out the tool, saving 5 hours weekly.", "I built a tool");
    expect(g.text).toBeNull();
    expect(g.flags.length).toBe(1);
  });

  it("checks confirmed metric values", () => {
    expect(isConfirmedMetricValue("30")).toBe(true);
    expect(isConfirmedMetricValue("unknown")).toBe(false);
    expect(isConfirmedMetricValue(" ")).toBe(false);
    expect(isConfirmedMetricValue("TBD")).toBe(false);
    expect(isConfirmedMetricValue("[number removed — unsupported]")).toBe(false);
  });

  it("verifies extracted source quotes and metrics against raw text", () => {
    const raw = "Product Manager at Acme\n- Reduced costs by 12%";
    const ok = verifyExtractedItem(raw, { source_quote: "product   manager at acme", confidence: 0.9, uncertain_fields: [] });
    expect(ok.sourceSpan).toBe("Product Manager at Acme");
    expect(ok.confidence).toBe(0.9);
    expect(ok.uncertainFields).toEqual([]);
    const bad = verifyExtractedItem(raw, { source_quote: "Director at Globex", confidence: 0.95, uncertain_fields: ["title"] });
    expect(bad.sourceSpan).toBeNull();
    expect(bad.confidence).toBe(0.3);
    expect(bad.uncertainFields).toEqual(expect.arrayContaining(["title", "source_quote", "confidence"]));
    expect(metricInText(raw, "12")).toBe(true);
    expect(metricInText(raw, "15")).toBe(false);
  });

  it("misc helpers", () => {
    expect(miningTopicKey("project", "p1", "outcome", "Partner Onboarding!")).toBe("project:p1:outcome:partner_onboarding");
    expect(evidenceHasResult({ claim: "Ran workshops", metricValue: null })).toBe(false);
    expect(evidenceHasResult({ claim: "x", metricValue: "10" })).toBe(true);
    expect(evidenceHasResult({ claim: "x", outcomeStage: "deployed" })).toBe(true);
    expect(stageExceeds("deployed", "design")).toBe(true);
    expect(stageExceeds("design", "design")).toBe(false);
    expect(stageExceeds("concept", null)).toBe(true);
    expect(classifyGapDeterministic("not_measured", null)).toBe("missing_documentation");
    expect(classifyGapDeterministic("answered", "I have never used Kafka")).toBe("missing_skill");
    expect(formatMonths(30)).toBe("2 yrs 6 mos");
    expect(formatMonths(0)).toBe("0 mos");
  });
});

describe("profile fixtures produce schema-valid output", () => {
  it("profile_extract", () => {
    const out = handlers.profile_extract({ text: "Ana\nPM at Acme, 2020-01 - Present\n- Grew usage by 10%\nSkills: SQL" });
    const parsed = ProfileExtractSchema.parse(out);
    expect(parsed.experiences[0].employer).toBe("Acme");
    expect(parsed.achievements[0].metric_value).toBe("10");
  });
  it("mining + story", () => {
    expect(MiningQuestionsSchema.parse(handlers.mining_questions({ targetLabel: "X", focuses: ["ownership"] })).questions.length).toBe(1);
    expect(MiningPhrasingSchema.parse(handlers.mining_phrasing({ question: "q", answer: "I did it" })).gap_type).toBe("missing_documentation");
    expect(StoryDraftSchema.parse(handlers.story_draft({ evidence: [{ alias: "EV1", claim: "c", metricValue: null, metricUnit: null }] })).evidence_ids).toEqual(["EV1"]);
  });
});
