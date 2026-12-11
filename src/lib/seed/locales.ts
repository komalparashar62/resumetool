import type { LocaleRuleSet } from "../db/schema";

/**
 * Initial country resume profiles. These are INITIAL ASSUMPTIONS, not verified universal rules.
 * They are seeded as `verificationStatus: "unverified"`; the UI shows this uncertainty and users can
 * review/edit them (creating a new user-owned version). Reference links are starting points to review,
 * not proof that a rule applies. All profiles keep ATS-safe defaults: no photo, DOB, marital status,
 * nationality, ID numbers or full home address unless the user deliberately overrides for a lawful requirement.
 */
const baseLabels = { summary: "Summary", skills: "Skills", experience: "Experience", projects: "Projects", education: "Education", certifications: "Certifications" };
const safePersonal = { dateOfBirth: "omit", maritalStatus: "omit", nationality: "omit", fullAddress: "omit" } as const;

export interface LocaleSeed {
  code: string;
  name: string;
  rules: LocaleRuleSet;
  sources: { title: string; url: string; reviewedAt: string | null }[];
}

export const LOCALE_SEEDS: LocaleSeed[] = [
  {
    code: "US",
    name: "United States",
    rules: { pageSize: "LETTER", lengthPages: { min: 1, max: 2 }, spelling: "en-US", dateFormat: "MMM YYYY", sectionLabels: baseLabels, contactConventions: "City, State; phone; email; LinkedIn/portfolio URL. No full street address needed.", photo: "omit", personalData: safePersonal, notes: ["Commonly 1 page for early career, up to 2 pages for experienced candidates (assumption).", "Photos and personal details such as age or marital status are generally not included."] },
    sources: [{ title: "U.S. EEOC — prohibited practices (reference to review)", url: "https://www.eeoc.gov/", reviewedAt: null }],
  },
  {
    code: "UK",
    name: "United Kingdom",
    rules: { pageSize: "A4", lengthPages: { min: 1, max: 2 }, spelling: "en-GB", dateFormat: "MMM YYYY", sectionLabels: { ...baseLabels, summary: "Profile" }, contactConventions: "Town/city, phone, email, LinkedIn. Often called a CV.", photo: "omit", personalData: safePersonal, notes: ["Typically up to 2 pages (assumption).", "British spelling (e.g. 'organised', 'optimise')."] },
    sources: [{ title: "GOV.UK — Equality Act 2010 guidance (reference to review)", url: "https://www.gov.uk/guidance/equality-act-2010-guidance", reviewedAt: null }],
  },
  {
    code: "CA",
    name: "Canada",
    rules: { pageSize: "LETTER", lengthPages: { min: 1, max: 2 }, spelling: "en-CA", dateFormat: "MMM YYYY", sectionLabels: baseLabels, contactConventions: "City, Province; phone; email; LinkedIn.", photo: "omit", personalData: safePersonal, notes: ["Configurable default; Canadian spelling is close to British for many words (assumption)."] },
    sources: [{ title: "Government of Canada Job Bank (reference to review)", url: "https://www.jobbank.gc.ca/", reviewedAt: null }],
  },
  {
    code: "DE",
    name: "Germany",
    rules: { pageSize: "A4", lengthPages: { min: 1, max: 2 }, spelling: "en-GB", dateFormat: "MM/YYYY", sectionLabels: { ...baseLabels, summary: "Profile" }, contactConventions: "City, phone, email, LinkedIn/XING. German-language roles may expect a German Lebenslauf.", photo: "omit", personalData: safePersonal, notes: ["Photos were traditionally common but are optional; ATS template omits by default (assumption).", "If the employer asks for German, write the resume in German yourself — names, degrees and titles are never auto-translated."] },
    sources: [{ title: "Make it in Germany — official portal (reference to review)", url: "https://www.make-it-in-germany.com/en/", reviewedAt: null }],
  },
  {
    code: "AE",
    name: "United Arab Emirates",
    rules: { pageSize: "A4", lengthPages: { min: 1, max: 2 }, spelling: "en-GB", dateFormat: "MMM YYYY", sectionLabels: baseLabels, contactConventions: "City, phone with country code, email, LinkedIn. Some employers request visa status or nationality — include only if requested and lawful.", photo: "omit", personalData: safePersonal, notes: ["Photos and nationality are sometimes requested in the region; omitted by default and only added as a deliberate override (assumption)."] },
    sources: [{ title: "UAE Government portal (reference to review)", url: "https://u.ae/en", reviewedAt: null }],
  },
  {
    code: "SG",
    name: "Singapore",
    rules: { pageSize: "A4", lengthPages: { min: 1, max: 2 }, spelling: "en-GB", dateFormat: "MMM YYYY", sectionLabels: baseLabels, contactConventions: "Phone with country code, email, LinkedIn.", photo: "omit", personalData: safePersonal, notes: ["Fair employment guidelines discourage age, race and similar details (assumption to verify)."] },
    sources: [{ title: "TAFEP — fair employment practices (reference to review)", url: "https://www.tal.sg/tafep", reviewedAt: null }],
  },
  {
    code: "AU",
    name: "Australia",
    rules: { pageSize: "A4", lengthPages: { min: 2, max: 3 }, spelling: "en-AU", dateFormat: "MMM YYYY", sectionLabels: { ...baseLabels, summary: "Career Summary" }, contactConventions: "City, State; phone; email; LinkedIn.", photo: "omit", personalData: safePersonal, notes: ["Two to three pages is often acceptable for experienced candidates (assumption)."] },
    sources: [{ title: "Fair Work Ombudsman (reference to review)", url: "https://www.fairwork.gov.au/", reviewedAt: null }],
  },
  {
    code: "IN",
    name: "India",
    rules: { pageSize: "A4", lengthPages: { min: 1, max: 2 }, spelling: "en-IN", dateFormat: "MMM YYYY", sectionLabels: baseLabels, contactConventions: "City, phone with +91, email, LinkedIn.", photo: "omit", personalData: safePersonal, notes: ["Photos, date of birth and marital status are sometimes seen on Indian resumes but are not needed for ATS; omitted by default (assumption).", "Notice period is often discussed; keep it out of the resume unless requested."] },
    sources: [],
  },
  {
    code: "NL",
    name: "Netherlands",
    rules: { pageSize: "A4", lengthPages: { min: 1, max: 2 }, spelling: "en-GB", dateFormat: "MMM YYYY", sectionLabels: { ...baseLabels, summary: "Profile" }, contactConventions: "City, phone with country code, email, LinkedIn.", photo: "omit", personalData: safePersonal, notes: ["Concise 1–2 page CVs are common (assumption)."] },
    sources: [{ title: "Government of the Netherlands (reference to review)", url: "https://www.government.nl/", reviewedAt: null }],
  },
  {
    code: "GENERIC",
    name: "Generic (safe default)",
    rules: { pageSize: "A4", lengthPages: { min: 1, max: 2 }, spelling: "other", dateFormat: "MMM YYYY", sectionLabels: baseLabels, contactConventions: "City/country, phone with country code, email, LinkedIn.", photo: "omit", personalData: safePersonal, notes: ["Used when the job location is unknown or unconfirmed. Conservative ATS-safe formatting; spelling follows your source text."] },
    sources: [],
  },
];

export const LOCALE_CODES = LOCALE_SEEDS.map((l) => l.code);
