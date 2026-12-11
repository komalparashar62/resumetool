import { describe, it, expect } from "vitest";
import { stripUnseenContactDetails, findContactDetails, checkCharLimit, trimToLimit, guardUnsupportedFacts, mentionsCompanyAndRole, findPlaceholders, checkDraft } from "@/lib/outreach/checks";
import { contactSearchLinks, roleKeywords } from "@/lib/outreach/links";

describe("contact-detail stripping", () => {
  it("removes emails, phones and URLs that were not in the inputs", () => {
    const text = "Hello there. Reach me at jane.doe@mail.com or +1 (415) 555-0199. Portfolio: https://jane.example.dev/work. Thanks!";
    const r = stripUnseenContactDetails(text, "Job at Acme. Apply via careers page.");
    expect(r.text).not.toContain("jane.doe@mail.com");
    expect(r.text).not.toContain("555-0199");
    expect(r.text).not.toContain("jane.example.dev");
    expect(r.removed.map((d) => d.kind).sort()).toEqual(["email", "phone", "url"]);
    expect(r.text).toBe("Hello there. Thanks!");
  });
  it("keeps details that appear in the inputs", () => {
    const inputs = "Send applications to jobs@acme.com, see https://acme.com/careers or call +44 20 7946 0958";
    const text = "I will email jobs@acme.com as listed on acme.com/careers. I can call +44 20 7946 0958. Or 020 7946 0958.";
    const r = stripUnseenContactDetails(text, inputs);
    expect(r.text).toContain("jobs@acme.com");
    expect(r.text).toContain("acme.com/careers");
    expect(r.text).toContain("+44 20 7946 0958");
    expect(r.text).not.toContain("Or 020");
  });
  it("does not treat year ranges or metrics as phone numbers", () => {
    expect(findContactDetails("Worked 2019-2023 and grew revenue 25% to 1,200 accounts").filter((d) => d.kind === "phone")).toHaveLength(0);
  });
  it("detects bare domains but not tech names like Node.js", () => {
    const kinds = findContactDetails("Built with Node.js; see example.io/x").map((d) => d.value);
    expect(kinds).toEqual(["example.io/x"]);
  });
});

describe("character limit", () => {
  it("flags text over the limit with counts", () => {
    expect(checkCharLimit("a".repeat(310), 300)).toEqual({ length: 310, limit: 300, withinLimit: false, overBy: 10 });
    expect(checkCharLimit("short", 300).withinLimit).toBe(true);
    expect(checkCharLimit("anything", null)).toMatchObject({ limit: null, withinLimit: true });
  });
  it("counts unicode characters, not bytes", () => {
    expect(checkCharLimit("₹€£", 3).withinLimit).toBe(true);
  });
  it("trims at a sentence or word boundary only on request", () => {
    const t = "First sentence here. Second sentence is longer than the limit allows.";
    expect(trimToLimit(t, 30)).toBe("First sentence here.");
    expect(trimToLimit("one two three four", 10)).toBe("one two");
    expect(trimToLimit("short", 10)).toBe("short");
  });
});

describe("unsupported facts stay blank", () => {
  it("replaces salary and work authorisation statements with placeholders", () => {
    const r = guardUnsupportedFacts("I love the mission. My salary expectation is $150,000 per year. I am authorized to work in the US without sponsorship. Thanks.");
    expect(r.text).toContain("[add salary expectation]");
    expect(r.text).toContain("[add work authorisation status]");
    expect(r.text).not.toMatch(/150,000|authorized/);
    expect(r.missing.sort()).toEqual(["[add salary expectation]", "[add work authorisation status]"]);
    expect(r.text.startsWith("I love the mission.")).toBe(true);
  });
  it("keeps statements the user wrote themselves", () => {
    const own = "My salary expectation is $150,000 per year.";
    const r = guardUnsupportedFacts(`Hello. ${own}`, own);
    expect(r.text).toContain("$150,000");
  });
  it("finds placeholders", () => {
    expect(findPlaceholders("Hi [add notice period] and [Add notice period] [add salary expectation]")).toHaveLength(2);
  });
});

describe("company/role and search links", () => {
  it("checks the actual company and role are named", () => {
    expect(mentionsCompanyAndRole("Applying for Senior Product Manager at Acme Robotics", "Acme Robotics", "Senior Product Manager, Payments")).toEqual({ company: true, role: true });
    expect(mentionsCompanyAndRole("Applying for a role", "Acme", "Designer")).toEqual({ company: false, role: false });
    const c = checkDraft("x".repeat(20), { company: "Acme", title: "PM", charLimit: 10 });
    expect(c.checks.find((k) => k.id === "char_limit")?.ok).toBe(false);
    expect(c.checks.find((k) => k.id === "company")?.ok).toBe(false);
  });
  it("builds search links from company and role keywords only", () => {
    expect(roleKeywords("Senior Product Manager, Payments")).toBe("Product Manager");
    const links = contactSearchLinks("Acme Robotics", "Senior Product Manager");
    expect(links[0].url).toBe("https://www.linkedin.com/search/results/people/?keywords=Acme%20Robotics%20Product%20Manager");
    expect(links.every((l) => l.url.startsWith("https://"))).toBe(true);
    expect(contactSearchLinks(null, "PM")).toEqual([]);
  });
});
