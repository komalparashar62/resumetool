/**
 * Deterministic TEST FIXTURES for the "resume" area. Used only when CAREEROS_FIXTURE_AI=1 in test/e2e runs.
 * Output is clearly labelled as fixture data in the UI and must never be presented as real AI output.
 * Each handler receives the `fixtureInput` passed to runStructured()/runText() and returns schema-valid output.
 * Handlers reference only aliases passed in fixtureInput.
 *
 * Test controls (to exercise deterministic guards):
 * - fixtureInput.injectFakeMetric or env CAREEROS_FIXTURE_RESUME_INJECT containing "fake_metric": the first
 *   bullet gets a metric that is not in any evidence.
 * - fixtureInput.injectDeploymentClaim or env containing "deployment_claim": the first project bullet claims a launch.
 */
import type { FixtureHandlers } from "./types";

interface GenItem {
  source: string;
  kind: "experience" | "project";
  maxBullets: number;
  evidence: { alias: string; text: string; requirementAliases: string[] }[];
}

function inject(input: Record<string, unknown>, flag: "fake_metric" | "deployment_claim"): boolean {
  if (flag === "fake_metric" && input.injectFakeMetric) return true;
  if (flag === "deployment_claim" && input.injectDeploymentClaim) return true;
  return (process.env.CAREEROS_FIXTURE_RESUME_INJECT ?? "").split(",").includes(flag);
}

export const handlers: FixtureHandlers = {
  resume_generate: (input: { items: GenItem[]; skills: string[]; summaryEvidence: string[]; includeSummary: boolean; headline: string | null }) => {
    const items = input.items.map((it) => ({
      source: it.source,
      bullets: it.evidence.slice(0, it.maxBullets).map((e) => ({ text: e.text, evidence: [e.alias], requirements: e.requirementAliases.slice(0, 3) })),
    }));
    const first = items.find((i) => i.bullets.length);
    if (first && inject(input as unknown as Record<string, unknown>, "fake_metric")) first.bullets[0].text = `${first.bullets[0].text.replace(/\.$/, "")}, increasing revenue by 47%`;
    const proj = items.find((i, idx) => input.items[idx].kind === "project" && i.bullets.length);
    if (proj && inject(input as unknown as Record<string, unknown>, "deployment_claim")) proj.bullets[0].text = `${proj.bullets[0].text.replace(/\.$/, "")} and launched it to production customers`;
    const summary =
      input.includeSummary && input.summaryEvidence.length
        ? { text: `${input.headline ?? "Professional"} with hands-on experience${input.skills.length ? ` in ${input.skills.slice(0, 3).join(", ")}` : ""}.`, evidence: input.summaryEvidence.slice(0, 2), requirements: [] }
        : null;
    return { summary, skills: input.skills.slice(0, 12), items, warnings: [] };
  },

  claim_review: (input: { claims: { entry: string; text: string; evidence: string[]; deterministicIssue: boolean }[] }) => ({
    claims: input.claims.map((c) => ({
      entry: c.entry,
      text: c.text,
      evidence: c.evidence,
      verdict: !c.evidence.length || c.deterministicIssue ? "unsupported" : "supported",
      reason: !c.evidence.length ? "No approved evidence cited." : c.deterministicIssue ? "Contains a detail not present in the cited evidence." : "Matches the cited evidence.",
    })),
    conflicts: [],
    blocking_errors: [],
  }),

  recruiter_review: (input: { entries: { alias: string; text: string; evidence: string[]; section: string }[] }) => {
    const bullets = input.entries.filter((e) => e.section === "experience" || e.section === "projects");
    const a = bullets[0];
    const b = bullets[1] ?? bullets[0];
    const persp = (key: string) => ({
      key,
      strengths: [`Fixture strength for ${key}`],
      concerns: [`Fixture concern for ${key}`],
      questions: [`Fixture question for ${key}?`],
      edits: [] as { entry: string | null; suggested_text: string; rationale: string; evidence: string[] }[],
      evidence_gaps: [`Fixture evidence gap for ${key}`],
      confidence: "medium",
    });
    const hr = persp("hr_screening");
    const hm = persp("hiring_manager");
    const sen = persp("seniority");
    if (a) hr.edits.push({ entry: a.alias, suggested_text: `Delivered: ${a.text}`, rationale: "Lead with an action verb.", evidence: a.evidence });
    if (b) hm.edits.push({ entry: b.alias, suggested_text: `${b.text.replace(/\.$/, "")}, improving retention by 25%`, rationale: "Quantify the outcome.", evidence: b.evidence });
    sen.edits.push({ entry: null, suggested_text: "Add a line about strategic scope.", rationale: "General advice.", evidence: [] });
    return { perspectives: [hr, hm, sen] };
  },
};
