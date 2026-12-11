/** Client-side field definitions for Career Profile record forms (labels, input types, options). */

export const PROFILE_TABS = ["overview", "experience", "projects", "evidence", "skills", "education", "stories", "preferences", "import", "mining"] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number];

export type FieldType = "text" | "textarea" | "date" | "select" | "tags" | "checkbox" | "number" | "url";
export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: { value: string; label: string }[];
  hint?: string;
  wide?: boolean;
}

const opt = (values: readonly string[], labels: Record<string, string> = {}) => [{ value: "", label: "Unknown / not set" }, ...values.map((v) => ({ value: v, label: labels[v] ?? v.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) }))];

export const STAGE_LABEL: Record<string, string> = { concept: "Concept", design: "Design", development: "Development", pilot: "Pilot", deployed: "Deployed", measured: "Measured" };
export const STAGE_OPTIONS = opt(["concept", "design", "development", "pilot", "deployed", "measured"], STAGE_LABEL);
const DATE_HINT = "YYYY, YYYY-MM or YYYY-MM-DD. Leave blank if unknown.";

export type ProfileType = "experiences" | "education" | "certifications" | "skills" | "projects" | "evidence" | "stories";

export const TYPE_LABELS: Record<ProfileType, { one: string; many: string }> = {
  experiences: { one: "Experience", many: "Experience" },
  education: { one: "Education", many: "Education" },
  certifications: { one: "Certification", many: "Certifications" },
  skills: { one: "Skill", many: "Skills" },
  projects: { one: "Project", many: "Projects" },
  evidence: { one: "Evidence", many: "Evidence & achievements" },
  stories: { one: "Story", many: "Story bank" },
};

export const FIELDS: Record<ProfileType, FieldDef[]> = {
  experiences: [
    { key: "title", label: "Actual job title", type: "text", required: true, hint: "Your actual designation, not an equivalent." },
    { key: "employer", label: "Employer", type: "text", required: true },
    { key: "employmentType", label: "Employment type", type: "select", options: opt(["full_time", "part_time", "contract", "internship", "freelance", "other"]) },
    { key: "location", label: "Location", type: "text" },
    { key: "startDate", label: "Start date", type: "date", hint: DATE_HINT },
    { key: "endDate", label: "End date", type: "date", hint: DATE_HINT },
    { key: "isCurrent", label: "I currently work here", type: "checkbox" },
    { key: "description", label: "Description", type: "textarea", wide: true },
  ],
  education: [
    { key: "institution", label: "Institution", type: "text", required: true },
    { key: "degree", label: "Degree", type: "text" },
    { key: "field", label: "Field of study", type: "text" },
    { key: "startDate", label: "Start date", type: "date", hint: DATE_HINT },
    { key: "endDate", label: "End date", type: "date", hint: DATE_HINT },
    { key: "grade", label: "Grade", type: "text" },
  ],
  certifications: [
    { key: "name", label: "Certification", type: "text", required: true },
    { key: "issuer", label: "Issuer", type: "text" },
    { key: "issuedDate", label: "Issued", type: "date", hint: DATE_HINT },
    { key: "expiryDate", label: "Expires", type: "date", hint: DATE_HINT },
    { key: "credentialUrl", label: "Credential URL", type: "url", wide: true },
  ],
  skills: [
    { key: "name", label: "Skill", type: "text", required: true },
    { key: "category", label: "Category", type: "select", options: opt(["product", "technical", "domain", "tool", "language", "leadership", "other"]) },
    { key: "proficiency", label: "Proficiency (your own assessment)", type: "text", hint: "Only you set this — it is never inferred from job titles." },
    { key: "years", label: "Years of use", type: "number" },
    { key: "evidenceNote", label: "Where you used it", type: "textarea", wide: true },
  ],
  projects: [
    { key: "name", label: "Project name", type: "text", required: true },
    { key: "experienceId", label: "Role (experience)", type: "select", options: [] },
    { key: "projectStatus", label: "Project status", type: "select", options: STAGE_OPTIONS, hint: "Claims can never go beyond this stage without separate approved evidence." },
    { key: "confidentiality", label: "Confidentiality", type: "select", options: [{ value: "public", label: "Public" }, { value: "internal", label: "Internal" }, { value: "confidential", label: "Confidential (name withheld from AI)" }] },
    { key: "startDate", label: "Start date", type: "date", hint: DATE_HINT },
    { key: "endDate", label: "End date", type: "date", hint: DATE_HINT },
    { key: "businessProblem", label: "Business problem", type: "textarea", wide: true },
    { key: "contextDomain", label: "Context / domain", type: "text" },
    { key: "users", label: "Users", type: "text" },
    { key: "scope", label: "Scope", type: "textarea", wide: true },
    { key: "personalRole", label: "Your personal role", type: "textarea" },
    { key: "ownership", label: "What you owned", type: "textarea" },
    { key: "decisions", label: "Key decisions", type: "textarea" },
    { key: "collaboration", label: "Collaboration", type: "textarea" },
    { key: "technicalInvolvement", label: "Technical involvement", type: "textarea" },
    { key: "outcome", label: "Outcome", type: "textarea", hint: "Only what actually happened." },
    { key: "skillNames", label: "Skills", type: "tags" },
    { key: "domains", label: "Domains", type: "tags", hint: "e.g. B2B, banking technology, logistics, integrations, enterprise workflows" },
  ],
  evidence: [
    { key: "claim", label: "Claim", type: "textarea", required: true, wide: true, hint: "One atomic, verifiable statement." },
    { key: "kind", label: "Kind", type: "select", options: [{ value: "achievement", label: "Achievement" }, { value: "responsibility", label: "Responsibility" }, { value: "skill_claim", label: "Skill claim" }, { value: "fact", label: "Documented fact" }] },
    { key: "parent", label: "Linked to", type: "select", options: [] },
    { key: "contribution", label: "Contribution", type: "select", options: [{ value: "unknown", label: "Unknown" }, { value: "individual", label: "Individual (my own work)" }, { value: "team", label: "Team achievement" }] },
    { key: "outcomeStage", label: "Outcome stage this claims", type: "select", options: STAGE_OPTIONS },
    { key: "metricName", label: "Metric name", type: "text" },
    { key: "metricValue", label: "Exact metric value", type: "text", hint: "Leave blank if not measured — unconfirmed metrics stay draft." },
    { key: "metricUnit", label: "Unit", type: "text" },
    { key: "timeframe", label: "Timeframe", type: "text" },
    { key: "baseline", label: "Baseline (if known)", type: "text" },
    { key: "supportingNote", label: "Supporting note", type: "textarea", wide: true },
    { key: "skillNames", label: "Skills", type: "tags" },
  ],
  stories: [
    { key: "title", label: "Title", type: "text", required: true, wide: true },
    { key: "situation", label: "Situation", type: "textarea", wide: true },
    { key: "task", label: "Task", type: "textarea", wide: true },
    { key: "action", label: "Action", type: "textarea", wide: true },
    { key: "result", label: "Result", type: "textarea", wide: true, hint: "Leave blank if no result was recorded — never invent one." },
    { key: "tags", label: "Tags", type: "tags" },
    { key: "potentialQuestions", label: "Potential interview questions", type: "tags", hint: "Comma-separated" },
  ],
};

export function recordTitle(type: ProfileType, r: any): string {
  switch (type) {
    case "experiences":
      return `${r.title} — ${r.employer}`;
    case "education":
      return [r.degree, r.field].filter(Boolean).join(", ") ? `${[r.degree, r.field].filter(Boolean).join(", ")} — ${r.institution}` : r.institution;
    case "evidence":
      return r.claim;
    case "stories":
      return r.title;
    default:
      return r.name;
  }
}

export function dateRange(r: { startDate?: string | null; endDate?: string | null; isCurrent?: boolean }): string {
  if (!r.startDate && !r.endDate && !r.isCurrent) return "Dates unknown";
  return `${r.startDate ?? "start unknown"} – ${r.isCurrent ? "present" : (r.endDate ?? "end unknown")}`;
}

export const FIELD_LABEL: Record<string, string> = Object.fromEntries(Object.values(FIELDS).flatMap((fs) => fs.map((f) => [f.key, f.label])));
FIELD_LABEL.source_quote = "Source text not found in resume";
FIELD_LABEL.confidence = "Low extraction confidence";
FIELD_LABEL.contribution = "Contribution";
