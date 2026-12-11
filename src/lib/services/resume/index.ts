/**
 * Resume generation, locale rules, ATS validation & export, recruiter simulation and resume versions
 * (FR-09..FR-12, FR-17 for resumes). Server-only domain API used by routes and the orchestrator.
 */
export { generateResume, assembleResume, regenerateSection, mergeSection, RESUME_PROMPT_VERSION } from "./generate";
export {
  saveResumeRevision,
  changeLocale,
  restoreResumeVersion,
  markResumeReady,
  deleteResumeVersion,
  deletionImpact,
  compareResumeVersions,
  listJobResumes,
  insertVersion,
  ContentSchema,
  LOCALE_UNCONFIRMED,
  type ResumeVersion,
} from "./versions";
export { reviewClaims, runRecruiterReview, applySuggestions, listReviews } from "./review";
export { validateResume, exportResume, previewRender, downloadExport, listExports, computeValidation, renderAndCheck, type ExportFormat } from "./export";
export { getLocaleRule, getReadableLocaleRule, listLocaleRules, saveLocaleRule, markLocaleRuleReviewed, revertLocaleRule, personalDataOverrides, verificationLabel, SaveLocaleRuleInput, type LocaleRule } from "./locale";
export { getResumeDetail, listResumeLibrary, jobResumeOverview } from "./queries";
export { resumeToPlainText } from "../../resume/text";
