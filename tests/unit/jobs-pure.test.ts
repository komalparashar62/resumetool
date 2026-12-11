import { describe, it, expect } from "vitest";
import { locateQuote, buildSegments } from "@/lib/scoring/spans";
import { computeKeywordCoverage } from "@/lib/scoring/keywords";
import { canonicalizeUrl } from "@/lib/util";
import {
  detectDuplicates,
  jobIdentityKey,
  resumeContentToText,
  verifyRedFlags,
  guessCountryCode,
  splitLocations,
  parseCompensation,
  computePreferenceFit,
  mapJobPosting,
  provisionalTitle,
  type DuplicatePool,
} from "@/lib/services/jobs/pure";
import type { ResumeContent } from "@/lib/db/schema";

describe("span location and merging on edited / multilingual text", () => {
  it("relocates a quote after the JD text was edited before it", () => {
    const v1 = "Requirements:\n- Strong SQL skills\n- Python is a plus";
    const v2 = "NEW INTRO PARAGRAPH ADDED.\n\nRequirements:\n-   Strong   SQL skills\n- Python is a plus";
    const s1 = locateQuote(v1, "Strong SQL skills")!;
    expect(v1.slice(s1.start, s1.end)).toBe("Strong SQL skills");
    const s2 = locateQuote(v2, "Strong SQL skills")!;
    expect(s2).not.toBeNull();
    expect(v2.slice(s2.start, s2.end)).toBe("Strong   SQL skills");
    expect(s2.start).toBeGreaterThan(s1.start);
  });
  it("locates quotes in German and accented text (case/whitespace tolerant)", () => {
    const de = "Anforderungen:\n• Mehrjährige Erfahrung mit SQL und Python\n• Fließende Deutschkenntnisse (C1)";
    const s = locateQuote(de, "fließende  deutschkenntnisse (c1)")!;
    expect(de.slice(s.start, s.end)).toBe("Fließende Deutschkenntnisse (C1)");
    const fr = "Expérience en gestion de produit — 5 ans minimum";
    const f = locateQuote(fr, "Expérience en gestion de produit")!;
    expect(fr.slice(f.start, f.end)).toBe("Expérience en gestion de produit");
  });
  it("returns null for quotes that are not in the text (never trusted blindly)", () => {
    expect(locateQuote("Strong SQL skills", "Kubernetes expertise")).toBeNull();
    expect(locateQuote("Strong SQL skills", "")).toBeNull();
  });
  it("merges overlapping highlights deterministically and preserves the original text", () => {
    const text = "Must have 5+ years of SQL and Python experience.";
    const a = locateQuote(text, "5+ years of SQL")!;
    const b = locateQuote(text, "SQL and Python")!;
    const segs = buildSegments(text, [
      { start: a.start, end: a.end, ids: ["r1"], priorityKey: 1, state: "partial" },
      { start: b.start, end: b.end, ids: ["r2"], priorityKey: 3, state: "supported" },
    ]);
    expect(segs.map((s) => s.text).join("")).toBe(text);
    const overlap = segs.find((s) => s.text === "SQL")!;
    expect(overlap.spans!.ids).toEqual(["r1", "r2"]);
    expect(overlap.spans!.state).toBe("supported");
    for (let i = 1; i < segs.length; i++) expect(segs[i].start).toBe(segs[i - 1].end);
    expect(buildSegments(text, [])).toEqual([{ text, start: 0, end: text.length, spans: null }]);
  });
});

describe("duplicate detection rules", () => {
  const base = (o: Partial<DuplicatePool>): DuplicatePool => ({
    id: "j1",
    title: "Senior Product Manager",
    companyName: "Acme GmbH",
    locationText: "Berlin, Germany",
    canonicalUrl: null,
    contentHashes: ["h1"],
    status: "saved",
    archivedAt: null,
    duplicateDecision: null,
    duplicateOfJobId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...o,
  });
  it("matches canonical URLs that differ only by tracking params, case and trailing slash", () => {
    const a = canonicalizeUrl("https://WWW.Jobs.example.com/roles/123/?utm_source=x&gh_src=y#apply");
    const b = canonicalizeUrl("https://jobs.example.com/roles/123");
    expect(a).toBe(b);
    const d = detectDuplicates({ canonicalUrl: b, contentHashes: ["zz"], companyName: "Other", title: "Other", locationText: null }, [base({ canonicalUrl: a, contentHashes: ["h9"] })]);
    expect(d).toHaveLength(1);
    expect(d[0].reasons).toEqual(["same_url"]);
  });
  it("matches normalised company + title + location (legal suffix, case, punctuation)", () => {
    expect(jobIdentityKey("ACME gmbh", "senior product manager!", "berlin,  germany")).toBe(jobIdentityKey("Acme GmbH", "Senior Product Manager", "Berlin, Germany"));
    const d = detectDuplicates({ canonicalUrl: null, contentHashes: ["new"], companyName: "acme", title: "SENIOR PRODUCT MANAGER", locationText: "Berlin, Germany" }, [base({})]);
    expect(d[0].reasons).toEqual(["same_company_title_location"]);
    expect(d[0].reasonText).toMatch(/company, title and location/);
  });
  it("different location is not an identity duplicate; missing company/title never matches", () => {
    expect(detectDuplicates({ canonicalUrl: null, contentHashes: ["new"], companyName: "Acme", title: "Senior Product Manager", locationText: "London" }, [base({})])).toHaveLength(0);
    expect(jobIdentityKey(null, "PM", "x")).toBeNull();
  });
  it("matches identical content hashes and lists all reasons", () => {
    const d = detectDuplicates({ canonicalUrl: null, contentHashes: ["h1"], companyName: "Acme", title: "Senior Product Manager", locationText: "Berlin, Germany" }, [base({})]);
    expect(d[0].reasons.sort()).toEqual(["same_company_title_location", "same_content"]);
  });
  it("skips itself, jobs already merged, and pairs retained as distinct", () => {
    const subject = { id: "j2", canonicalUrl: null, contentHashes: ["h1"], companyName: null, title: null, locationText: null };
    expect(detectDuplicates(subject, [base({ id: "j2" })])).toHaveLength(0);
    expect(detectDuplicates(subject, [base({ duplicateDecision: "merged", duplicateOfJobId: "jX" })])).toHaveLength(0);
    expect(detectDuplicates(subject, [base({ duplicateDecision: "retained_distinct", duplicateOfJobId: "j2" })])).toHaveLength(0);
    expect(detectDuplicates(subject, [base({ duplicateDecision: "retained_distinct", duplicateOfJobId: "j3" })])).toHaveLength(1);
  });
});

describe("keyword text builder", () => {
  const content: ResumeContent = {
    contact: { name: "Jane Doe", email: "jane@example.test", phone: null, location: "Berlin", links: [] },
    sections: [
      { id: "s1", type: "summary", title: "Summary", items: [{ id: "i0", heading: "", entries: [{ id: "e0", text: "Product manager focused on data platforms.", evidenceIds: [], requirementIds: [] }] }] },
      { id: "s2", type: "experience", title: "Experience", items: [{ id: "i1", heading: "Product Manager", subheading: "Beta Corp · Berlin", entries: [{ id: "e1", text: "Ran A/B testing programme using SQL dashboards.", evidenceIds: ["ev1"], requirementIds: [] }] }] },
      { id: "s3", type: "skills", title: "Skills", items: [{ id: "i2", heading: "Tools", entries: [{ id: "e2", text: "Python, Tableau", evidenceIds: [], requirementIds: [] }] }] },
    ],
  };
  it("joins contact, section titles, item headings/subheadings and entry text", () => {
    const t = resumeContentToText(content);
    for (const s of ["Jane Doe", "Berlin", "Experience", "Product Manager", "Beta Corp · Berlin", "Ran A/B testing programme using SQL dashboards.", "Python, Tableau"]) expect(t).toContain(s);
    expect(t).not.toContain("jane@example.test");
    expect(resumeContentToText(null)).toBe("");
  });
  it("feeds keyword coverage with mandatory/preferred breakdown", () => {
    const kc = computeKeywordCoverage(
      [
        { term: "SQL", mandatoryState: "mandatory", category: "skill" },
        { term: "A/B testing", mandatoryState: "mandatory", category: "skill" },
        { term: "Kubernetes", mandatoryState: "preferred", category: "tool" },
        { term: "Own the roadmap", mandatoryState: "unclear", category: "responsibility" },
      ],
      resumeContentToText(content),
      "rv1",
    );
    expect(kc.total).toBe(3);
    expect(kc.matched).toBe(2);
    expect(kc.percent).toBe(66.7);
    expect(kc.mandatory).toEqual({ matched: 2, total: 2 });
    expect(kc.preferred).toEqual({ matched: 0, total: 1 });
  });
});

describe("red flags, locations, compensation and preference fit", () => {
  it("keeps explicit flags only when the quote is in the JD; otherwise labels interpretation", () => {
    const jd = "We work hard, play hard.\nUnpaid trial week required.";
    const flags = verifyRedFlags(jd, [
      { text: "Unpaid trial", quote: "unpaid trial week", kind: "explicit", explanation: "x" },
      { text: "Invented", quote: "mandatory weekend shifts", kind: "explicit", explanation: "y" },
      { text: "No salary", quote: null, kind: "interpretation", explanation: "z" },
    ]);
    expect(flags[0]).toMatchObject({ kind: "explicit", quote: "Unpaid trial week" });
    expect(jd.slice(flags[0].spanStart!, flags[0].spanEnd!)).toBe("Unpaid trial week");
    expect(flags[1]).toMatchObject({ kind: "interpretation", quote: null, spanStart: null });
    expect(flags[2]).toMatchObject({ kind: "interpretation", quote: null });
  });
  it("splits multiple locations but keeps 'City, Country'", () => {
    expect(splitLocations("London; Berlin / Remote (EU)")).toEqual(["London", "Berlin", "Remote (EU)"]);
    expect(splitLocations("Berlin, Germany")).toEqual(["Berlin, Germany"]);
    expect(splitLocations("")).toEqual([]);
  });
  it("suggests a country code only for a single clear location", () => {
    expect(guessCountryCode("Berlin, Germany")).toBe("DE");
    expect(guessCountryCode("San Francisco, CA")).toBe("US");
    expect(guessCountryCode("Toronto, Canada")).toBe("CA");
    expect(guessCountryCode("London or Amsterdam")).toBeNull();
    expect(guessCountryCode("Remote")).toBeNull();
  });
  it("parses compensation ranges and refuses to annualise hourly pay", () => {
    expect(parseCompensation("€80,000 - €95,000 per year")).toMatchObject({ min: 80000, max: 95000, currency: "EUR" });
    expect(parseCompensation("$120k–$150k")).toMatchObject({ min: 120000, max: 150000, currency: null, ambiguousDollar: true });
    expect(parseCompensation("₹25 LPA")).toMatchObject({ min: 2500000, currency: "INR" });
    expect(parseCompensation("£30 per hour")).toBeNull();
    expect(parseCompensation("Competitive")).toBeNull();
  });
  it("computes preference fit deterministically with explicit unknowns", () => {
    const job = { title: "Senior Product Manager", workModel: "hybrid", locations: ["Berlin, Germany"], locationText: "Berlin, Germany", countryCode: null, metadata: { compensation: "€80,000 - €95,000 per year", industry: null } };
    const rows = computePreferenceFit(job, { workModel: "hybrid", countries: ["DE"], compensationMin: 90000, compensationCurrency: "EUR", targetRoles: ["Product Manager"], industries: [] });
    const by = Object.fromEntries(rows.map((r) => [r.factor, r.state]));
    expect(by).toEqual({ "Work model": "match", Location: "match", Compensation: "partial", "Target role": "match", Industry: "unknown" });
    const none = computePreferenceFit(job, null);
    expect(none.every((r) => r.state === "unknown")).toBe(true);
    const usd = computePreferenceFit(job, { workModel: "remote", countries: ["United Kingdom"], compensationMin: 100000, compensationCurrency: "USD", targetRoles: [], industries: [] });
    expect(usd.find((r) => r.factor === "Compensation")!.state).toBe("unknown");
    expect(usd.find((r) => r.factor === "Location")!.state).toBe("mismatch");
    expect(usd.find((r) => r.factor === "Work model")!.state).toBe("partial");
  });
  it("maps JSON-LD JobPosting fields and builds a provisional title", () => {
    const m = mapJobPosting({
      "@type": "JobPosting",
      title: "Data Analyst",
      hiringOrganization: { name: "Beta Ltd" },
      jobLocation: [{ address: { addressLocality: "London", addressCountry: "UK" } }, { address: { addressLocality: "Leeds", addressCountry: { name: "UK" } } }],
      description: "<p>Analyse data.</p><ul><li>SQL required</li></ul>",
      validThrough: "2027-01-31",
      baseSalary: { currency: "GBP", value: { minValue: 40000, maxValue: 50000, unitText: "YEAR" } },
    })!;
    expect(m).toMatchObject({ title: "Data Analyst", company: "Beta Ltd", locations: ["London, UK", "Leeds, UK"], validThrough: "2027-01-31", compensation: "GBP 40000–50000 per year" });
    expect(m.description).toContain("SQL required");
    expect(provisionalTitle("\n\n## Senior PM\nMore text")).toBe("Senior PM");
  });
});
