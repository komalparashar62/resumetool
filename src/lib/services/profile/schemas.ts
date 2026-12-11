/** Zod input schemas for Career profile records (shared by routes and services). */
import { z } from "zod";
import { normalizePartialDate } from "./pure";

const str = (max = 2000) => z.string().max(max).nullable().optional().transform((v) => (v == null || v.trim() === "" ? null : v.trim()));
const reqStr = (max = 300) => z.string().trim().min(1).max(max);
const dateStr = z
  .string()
  .max(20)
  .nullable()
  .optional()
  .transform((v, ctx) => {
    if (v == null || v.trim() === "") return null;
    const n = normalizePartialDate(v);
    if (!n) {
      ctx.addIssue({ code: "custom", message: `Invalid date "${v}" — use YYYY, YYYY-MM or YYYY-MM-DD, or leave blank if unknown` });
      return z.NEVER;
    }
    return n;
  });
const strList = z.array(z.string().trim().min(1).max(200)).max(100).optional();

export const STAGES = ["concept", "design", "development", "pilot", "deployed", "measured"] as const;
export const EMPLOYMENT_TYPES = ["full_time", "part_time", "contract", "internship", "freelance", "other"] as const;
export const SKILL_CATEGORIES = ["product", "technical", "domain", "tool", "language", "leadership", "other"] as const;
export const CONFIDENTIALITY = ["public", "internal", "confidential"] as const;
export const CONTRIBUTIONS = ["individual", "team", "unknown"] as const;
export const EVIDENCE_KINDS = ["achievement", "responsibility", "skill_claim", "fact"] as const;
export const PARENT_TYPES = ["experience", "project", "education", "certification", "skill", "general"] as const;
export const WORK_MODELS = ["remote", "hybrid", "onsite", "flexible", "unknown"] as const;

export const ExperienceInput = z.object({
  employer: reqStr(),
  title: reqStr(),
  employmentType: z.enum(EMPLOYMENT_TYPES).nullable().optional(),
  location: str(200),
  startDate: dateStr,
  endDate: dateStr,
  isCurrent: z.boolean().optional(),
  description: str(5000),
});

export const EducationInput = z.object({
  institution: reqStr(),
  degree: str(200),
  field: str(200),
  startDate: dateStr,
  endDate: dateStr,
  grade: str(100),
});

export const CertificationInput = z.object({
  name: reqStr(),
  issuer: str(200),
  issuedDate: dateStr,
  expiryDate: dateStr,
  credentialUrl: str(500).refine((v) => !v || /^https?:\/\//i.test(v), "Credential URL must start with http:// or https://"),
});

export const SkillInput = z.object({
  name: reqStr(120),
  category: z.enum(SKILL_CATEGORIES).nullable().optional(),
  proficiency: str(60),
  years: z.number().min(0).max(70).nullable().optional(),
  evidenceNote: str(2000),
});

export const ProjectInput = z.object({
  name: reqStr(),
  experienceId: z.string().max(64).nullable().optional(),
  businessProblem: str(),
  contextDomain: str(500),
  users: str(1000),
  scope: str(),
  personalRole: str(1000),
  ownership: str(1000),
  decisions: str(),
  collaboration: str(),
  technicalInvolvement: str(),
  outcome: str(),
  projectStatus: z.enum(STAGES).nullable().optional(),
  startDate: dateStr,
  endDate: dateStr,
  confidentiality: z.enum(CONFIDENTIALITY).optional(),
  skillNames: strList,
  domains: strList,
});

export const EvidenceInput = z.object({
  parentType: z.enum(PARENT_TYPES).optional(),
  parentId: z.string().max(64).nullable().optional(),
  kind: z.enum(EVIDENCE_KINDS).optional(),
  claim: reqStr(2000),
  metricName: str(200),
  metricValue: str(100),
  metricUnit: str(60),
  timeframe: str(100),
  baseline: str(200),
  contribution: z.enum(CONTRIBUTIONS).optional(),
  outcomeStage: z.enum(STAGES).nullable().optional(),
  supportingNote: str(5000),
  skillNames: strList,
});

export const StoryInput = z.object({
  title: reqStr(),
  situation: str(5000),
  task: str(5000),
  action: str(5000),
  result: str(5000),
  evidenceIds: z.array(z.string().max(64)).max(50).optional(),
  tags: strList,
  potentialQuestions: z.array(z.string().trim().min(1).max(500)).max(50).optional(),
});

export const PersonalInput = z.object({
  fullName: str(200),
  headline: str(300),
  email: str(200).refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Enter a valid email address"),
  phone: str(60),
  city: str(120),
  country: str(120),
  links: z
    .array(z.object({ label: z.string().trim().min(1).max(60), url: z.string().trim().url().max(500).refine((u) => /^https?:\/\//i.test(u), "Links must be http(s)") }))
    .max(20)
    .optional(),
  summary: str(5000),
});

export const PreferencesInput = z.object({
  targetRoles: strList,
  industries: strList,
  countries: strList,
  languages: strList,
  compensationMin: z.number().min(0).max(1e9).nullable().optional(),
  compensationCurrency: z
    .string()
    .trim()
    .max(3)
    .nullable()
    .optional()
    .transform((v) => (v ? v.toUpperCase() : null))
    .refine((v) => !v || /^[A-Z]{3}$/.test(v), "Currency must be a 3-letter ISO code (e.g. USD, INR, EUR)"),
  compensationNotes: str(1000),
  workAuthorisation: z.array(z.object({ country: z.string().trim().min(1).max(80), status: z.string().trim().min(1).max(120) })).max(30).optional(),
  noticePeriod: str(120),
  workModel: z.enum(WORK_MODELS).nullable().optional(),
  relocationPriorities: str(2000),
  timezone: str(80),
});

export type RecordType = "experiences" | "education" | "certifications" | "skills" | "projects" | "evidence" | "stories";
export const RECORD_TYPES: RecordType[] = ["experiences", "education", "certifications", "skills", "projects", "evidence", "stories"];
/** Types managed by the generic /api/profile/[type] routes (evidence and stories have their own routes). */
export const BASIC_TYPES = ["experiences", "education", "certifications", "skills", "projects"] as const;
export type BasicType = (typeof BASIC_TYPES)[number];

export const INPUT_BY_TYPE = {
  experiences: ExperienceInput,
  education: EducationInput,
  certifications: CertificationInput,
  skills: SkillInput,
  projects: ProjectInput,
  evidence: EvidenceInput,
  stories: StoryInput,
} as const;

/** Maps an evidence parentType to the record type table. */
export const PARENT_TABLE: Record<string, RecordType | null> = {
  experience: "experiences",
  project: "projects",
  education: "education",
  certification: "certifications",
  skill: "skills",
  general: null,
};
export const TYPE_TO_PARENT: Partial<Record<RecordType, string>> = {
  experiences: "experience",
  projects: "project",
  education: "education",
  certifications: "certification",
  skills: "skill",
};

export const TYPE_LABEL: Record<RecordType, string> = {
  experiences: "Experience",
  education: "Education",
  certifications: "Certification",
  skills: "Skill",
  projects: "Project",
  evidence: "Evidence",
  stories: "Story",
};
