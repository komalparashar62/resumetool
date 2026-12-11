import { describe, it, expect } from "vitest";
import type { ResumeContent } from "@/lib/db/schema";
import { resumeToPlainText, canonicalLines } from "@/lib/resume/text";
import { diffResumes, jaccard } from "@/lib/resume/diff";
import { extractNumbers, unsupportedNumbers, stageClaimViolation, checkResumeContent, isBlockingWarning, type FactIndex } from "@/lib/resume/claims";
import { buildExportFilename, safePart } from "@/lib/resume/filename";
import { formatResumeDate, formatDateRange, sortReverseChrono } from "@/lib/resume/dates";
import { runExtractionChecks, textSimilarity, normalizeForCompare } from "@/lib/resume/checks";
import { LOCALE_SEEDS } from "@/lib/seed/locales";

function content(): ResumeContent {
  return {
    contact: { name: "Asha Rao", email: "asha@example.test", phone: "+44 20 7946 0000", location: "London", links: [{ label: "LinkedIn", url: "https://linkedin.com/in/a" }] },
    sections: [
      { id: "s1", type: "summary", title: "Summary", items: [{ id: "i1", heading: "", entries: [{ id: "e1", text: "Product manager focused on payments.", evidenceIds: ["ev1"], requirementIds: [] }] }] },
      {
        id: "s2",
        type: "experience",
        title: "Experience",
        items: [
          { id: "i2", heading: "Senior PM", subheading: "Acme · London", dates: "Mar 2021 – Present", sourceId: "ex1", entries: [{ id: "e2", text: "Reduced churn by 12% across 3 markets.", evidenceIds: ["ev1"], requirementIds: [] }, { id: "e3", text: "  ", evidenceIds: [], requirementIds: [] }] },
        ],
      },
      { id: "s3", type: "projects", title: "Projects", items: [{ id: "i3", heading: "Wallet", sourceId: "p1", entries: [{ id: "e4", text: "Designed wallet onboarding.", evidenceIds: ["ev2"], requirementIds: [] }] }] },
      { id: "s4", type: "certifications", title: "Certifications", items: [] },
    ],
  };
}

const facts: FactIndex = {
  records: {
    ev1: { id: "ev1", kind: "evidence", text: "Reduced churn by 12% across 3 markets metric 12 %", contribution: "team" },
    ev2: { id: "ev2", kind: "evidence", text: "Designed wallet onboarding", contribution: "individual", projectId: "p1" },
  },
  projectClaimable: { p1: "design" },
  experiences: [{ id: "ex1", title: "Senior PM", startDate: "2021-03", endDate: null, isCurrent: true }],
};

describe("plain-text builder", () => {
  it("renders contact, headings, items and bullets in canonical order, skipping empty sections/entries", () => {
    const t = resumeToPlainText(content());
    expect(t).toBe(
      [
        "Asha Rao",
        "asha@example.test | +44 20 7946 0000 | London | https://linkedin.com/in/a",
        "",
        "SUMMARY",
        "Product manager focused on payments.",
        "",
        "EXPERIENCE",
        "Senior PM",
        "Acme · London | Mar 2021 – Present",
        "- Reduced churn by 12% across 3 markets.",
        "",
        "PROJECTS",
        "Wallet",
        "- Designed wallet onboarding.",
      ].join("\n") + "\n",
    );
    expect(canonicalLines(content()).filter((l) => l.kind === "heading").map((l) => l.text)).toEqual(["Summary", "Experience", "Projects"]);
  });
});

describe("diff", () => {
  it("detects added, removed and reworded entries across versions", () => {
    const a = content();
    const b = content();
    b.sections[1].items[0].entries[0] = { id: "new1", text: "Reduced churn by 12% across three markets.", evidenceIds: ["ev1"], requirementIds: [] };
    b.sections[2].items[0].entries = [];
    b.sections[1].items[0].entries.push({ id: "e9", text: "Ran weekly pricing experiments.", evidenceIds: [], requirementIds: [] });
    b.sections[0].items[0].entries[0].text = "Payments product manager.";
    const d = diffResumes(a, b, "base");
    expect(d.baseVersionId).toBe("base");
    expect(d.reworded.map((r) => r.entryId).sort()).toEqual(["e1", "new1"]);
    expect(d.added.map((x) => x.text)).toEqual(["Ran weekly pricing experiments."]);
    expect(d.removed.map((x) => x.entryId)).toEqual(["e4"]);
    expect(diffResumes(null, a).added).toHaveLength(3);
    expect(diffResumes(a, structuredClone(a)).unchanged).toBe(3);
    expect(jaccard("Built SQL dashboards.", "built sql dashboards")).toBe(1);
  });
});

describe("unsupported-metric detector", () => {
  it("extracts and normalises numbers", () => {
    expect(extractNumbers("Grew ARR 1,200 to $3.50M (40%) on AWS S3 and EC2 in 2023")).toEqual(["1200", "3.5", "40", "2023"]);
  });
  it("flags numbers not present in cited evidence", () => {
    expect(unsupportedNumbers("Cut costs by 30% for 4 teams", ["Cut costs by 30 percent", "metric 4 teams"])).toEqual([]);
    expect(unsupportedNumbers("Cut costs by 35% for 4 teams", ["Cut costs by 30 percent for 4 teams"])).toEqual(["35"]);
  });
  it("produces blocking warnings with entry ids via checkResumeContent", () => {
    const c = content();
    c.sections[1].items[0].entries[0].text = "Led churn reduction of 15% across 3 markets.";
    const ws = checkResumeContent(c, facts);
    const metric = ws.find((w) => w.code === "unsupported_metric")!;
    expect(metric.entryId).toBe("e2");
    expect(isBlockingWarning(metric)).toBe(true);
    expect(ws.find((w) => w.code === "inflated_ownership")?.entryId).toBe("e2");
    expect(isBlockingWarning(ws.find((w) => w.code === "inflated_ownership")!)).toBe(false);
  });
  it("flags uncited entries, duplicates and conflicting dates", () => {
    const c = content();
    c.sections[1].items[0].entries.push({ id: "e5", text: "Reduced churn by 12% across 3 markets.", evidenceIds: ["ev1"], requirementIds: [] });
    c.sections[1].items[0].entries.push({ id: "e6", text: "Invented the internet.", evidenceIds: [], requirementIds: [] });
    c.sections[1].items[0].entries.push({ id: "e7", text: "My own words.", evidenceIds: [], requirementIds: [], manual: true });
    const f2: FactIndex = { ...facts, experiences: [{ id: "ex1", title: "Senior PM", startDate: "2021-03", endDate: "2020-01", isCurrent: false }] };
    const ws = checkResumeContent(c, f2);
    expect(ws.find((w) => w.code === "duplicate_bullet")?.entryId).toBe("e5");
    expect(ws.find((w) => w.code === "unsupported_claim")?.entryId).toBe("e6");
    expect(ws.find((w) => w.code === "uncited_manual")?.entryId).toBe("e7");
    expect(ws.some((w) => w.code === "conflicting_dates")).toBe(true);
  });
});

describe("stage-claim detector", () => {
  it("blocks deployment or measured claims beyond the claimable stage", () => {
    expect(stageClaimViolation("Launched the wallet to 10k users", "design")).toBe("deployed");
    expect(stageClaimViolation("Increased conversion by 12%", "deployed")).toBe("measured");
    expect(stageClaimViolation("Increased conversion by 12%", "measured")).toBeNull();
    expect(stageClaimViolation("Designed wallet onboarding", "concept")).toBeNull();
    const c = content();
    c.sections[2].items[0].entries[0].text = "Designed wallet onboarding and shipped it in production.";
    const ws = checkResumeContent(c, facts);
    expect(ws.find((w) => w.code === "stage_claim")?.entryId).toBe("e4");
  });
});

describe("filename template", () => {
  it("fills placeholders with safe characters", () => {
    expect(buildExportFilename("{name}_{company}_{role}_{locale}", { name: "Zoë O'Brien", company: "Acme & Co.", role: "Sr. PM / Payments", locale: "UK" }, "pdf")).toBe("Zoe-O-Brien_Acme-Co_Sr-PM-Payments_UK.pdf");
    expect(buildExportFilename(null, { name: "A B", company: null, role: "PM", locale: "US" }, "docx", { draft: true })).toBe("A-B_PM_US_DRAFT.docx");
    expect(buildExportFilename("../../etc/{name}", { name: "x" }, "txt")).toBe("etc_x.txt");
    expect(buildExportFilename("{unknown}", {}, "txt")).toBe("resume.txt");
    expect(buildExportFilename("{name} {version} {date}", { name: "A", version: 3, date: "2026-12-08" }, "pdf")).toBe("A_v3_2026-12-08.pdf");
    expect(safePart("  ")).toBe("");
  });
});

describe("dates", () => {
  it("formats per locale and sorts reverse-chronologically", () => {
    expect(formatResumeDate("2021-03", "MMM YYYY")).toBe("Mar 2021");
    expect(formatResumeDate("2021-03-15", "MM/YYYY")).toBe("03/2021");
    expect(formatResumeDate("2019", "MM/YYYY")).toBe("2019");
    expect(formatDateRange("2021-03", null, true)).toBe("Mar 2021 – Present");
    expect(formatDateRange(null, null, false)).toBeNull();
    const sorted = sortReverseChrono([
      { id: "a", startDate: "2015-01", endDate: "2017-01", isCurrent: false },
      { id: "b", startDate: "2020-01", endDate: null, isCurrent: true },
      { id: "c", startDate: "2017-02", endDate: "2019-12", isCurrent: false },
    ]);
    expect(sorted.map((s) => s.id)).toEqual(["b", "c", "a"]);
  });
});

describe("extraction checks", () => {
  const rules = LOCALE_SEEDS.find((l) => l.code === "UK")!.rules;
  it("passes when extracted text matches canonical and fails on lost content", () => {
    const c = content();
    const good = runExtractionChecks({ format: "txt", content: c, extracted: resumeToPlainText(c), pageCount: null, rules });
    expect(good.checks.every((x) => x.status === "pass")).toBe(true);
    const bad = runExtractionChecks({ format: "pdf", content: c, extracted: "Asha Rao\nExperience\nSummary\nsomething \u0000", pageCount: 4, rules });
    const st = Object.fromEntries(bad.checks.map((x) => [x.key, x.status]));
    expect(st).toMatchObject({ section_order: "fail", missing_characters: "fail", contact_integrity: "fail", date_integrity: "fail", page_count: "fail", text_similarity: "fail" });
    expect(textSimilarity("a b c d", "a b c d")).toBe(1);
    expect(normalizeForCompare("Mar 2021 – Present")).toBe("mar 2021 - present");
  });
});
