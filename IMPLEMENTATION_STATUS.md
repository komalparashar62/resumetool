# CareerOS — implementation status

All functional requirements FR-01 to FR-29 in [`docs/PRD.md`](docs/PRD.md) are implemented, including the one-click
"Prepare application" orchestration (§12.3). Nothing is a mockup: every screen reads and writes the local SQLite
database, every AI or search feature calls a real provider adapter, and every feature has an explicit
"not configured / unavailable" state and a manual path.

## Verification run (this build)

| Check | Command | Result |
|---|---|---|
| Type check | `npm run typecheck` | pass, 0 errors |
| Lint | `npm run lint` | pass, 0 errors, 0 warnings |
| Unit + integration tests | `npm test` | **47 files, 348 tests, all pass** |
| Production build | `npm run build` | pass (all routes compile) |
| End-to-end (Playwright, Chromium) | `npm run test:e2e` | **2 tests pass** (full flow + auth boundaries) |
| Live provider smoke tests | `npm run test:live` | **not run — no real credentials were available in the build environment** (see below) |

Unit/integration/e2e tests use deterministic **test fixtures** in place of AI and search providers
(`CAREEROS_FIXTURE_AI=1`, only honoured under `NODE_ENV=test` or `CAREEROS_E2E=1`, with a red TEST MODE banner).
They prove the app's logic, validation, persistence and UI wiring — not the quality of real model output.

### Skipped live tests (honest status)
No Anthropic, OpenAI, Tavily, Brave, Adzuna, Google OAuth or SMTP credentials were available, so these were **not**
exercised against the real services: real model calls (structured output, web search tool), Tavily/Brave search,
Adzuna job search, Google OAuth consent + Calendar/Gmail, SMTP delivery. The adapters are implemented against the
providers' documented APIs and covered by unit tests with mocked HTTP. Run `npm run test:live` after adding keys;
missing keys are reported as *skipped*, never as passed. The ECB exchange-rate source (Frankfurter, no key) is
also checked by `test:live`.

## Requirement → code → tests

Paths are relative to `src/`. "API" lists the main route folders under `app/api/`.

| FR | Requirement | Main code | Tests |
|---|---|---|---|
| FR-01 | Profile management & import (PDF/DOCX/TXT, review, approve/reject) | `lib/services/profile/{records,import,integrity}.ts`, `components/profile/*`, `app/(app)/profile`, `app/(app)/onboarding`; API `profile/*` | `integration/profile-import`, `unit/profile-pure`, `unit/profile-ui-render` |
| FR-02 | Project & achievement evidence (stage rules, metrics, revisions, invalidation) | `lib/services/profile/{records,integrity}.ts`, `lib/profile/rules.ts`; API `evidence/*` | `integration/profile-evidence`, `unit/profile-pure` |
| FR-03 | Experience mining (no repeat questions, invented numbers stripped, gap types) | `lib/services/profile/mining.ts`, `app/(app)/profile/mining`; API `mining/*` | `integration/profile-mining` |
| FR-04 | Story bank & preferences | `lib/services/profile/{stories,preferences}.ts`; API `stories/*`, `preferences/*` | `integration/profile-mining`, `integration/profile-preferences` |
| FR-05 | Job intake & extraction (paste/URL, SSRF-safe fetch, JSON-LD, duplicates, JD versions) | `lib/services/jobs/{intake,extract}.ts`, `lib/search/{safe-fetch,html}.ts`, `components/jobs/NewJobForm.tsx`; API `jobs/*` | `integration/jobs-intake`, `unit/safe-fetch`, `unit/jobs-pure` |
| FR-06 | Requirement classification & exact-span highlighting | `lib/services/jobs/extract.ts`, `lib/scoring/spans.ts`, `components/jobs/JdAnalysis.tsx` | `integration/jobs-analysis`, `unit/jobs-pure`, `unit/scoring` |
| FR-07 | Matching & deterministic scoring, keyword coverage, overrides, staleness | `lib/services/jobs/analyse.ts`, `lib/scoring/{fit,keywords}.ts`, `lib/services/stale.ts` | `integration/jobs-analysis`, `unit/scoring` |
| FR-08 | Eligibility & apply recommendation (hard blockers never hidden; red flags) | `lib/services/jobs/{analyse,pure}.ts` | `integration/jobs-analysis`, `unit/jobs-pure` |
| FR-09 | Evidence-grounded resume generation (no unsupported metrics/stage claims) | `lib/services/resume/*`, `lib/resume/{claims,checks}.ts`, `components/resume/*`, `app/(app)/jobs/[id]/resume`, `app/(app)/studio/resumes` | `integration/resume-generate`, `unit/resume-pure` |
| FR-10 | Locale rules (US, UK, CA, DE, AE, SG, AU, IN, NL, GENERIC fallback; user versions) | `lib/seed/locales.ts`, `lib/services/resume/locale.ts`, `components/resume/LocaleRulesEditor.tsx` | `integration/resume-locale`, `integration/resume-generate`, e2e |
| FR-11 | ATS readiness & export (PDF/DOCX/TXT, validation, critical failures block "validated") | `lib/services/resume/{render,export}.ts`; API `resumes/[id]/export`, `exports/[id]/download` | `integration/resume-export` |
| FR-12 | Recruiter & hiring-manager simulation (suggestions need approval) | `lib/services/resume/*` (`runRecruiterReview`, `applySuggestions`) | `integration/resume-generate` |
| FR-13 | Company research (sources with dates, opinion labels, unknowns, pasted sources) | `lib/services/research/{index,gather}.ts`, `lib/research/*`, `app/(app)/companies`, `app/(app)/jobs/[id]/company` | `integration/research-company`, `unit/research-findings` |
| FR-14 | Interview preparation (questions cite evidence/stories or become follow-ups) | `lib/services/interview/index.ts`, `lib/interview/{validate,categories}.ts`, `app/(app)/jobs/[id]/interview`, `app/(app)/interviews/plans` | `integration/interview-plan` |
| FR-15 | Preparation schedule (date known/unknown/soon; progress survives regeneration) | `lib/interview/schedule.ts` | `unit/interview-schedule`, `integration/interview-plan` |
| FR-16 | Application tracking (board/list, attempts, mark applied, reopen reason, interviews, .ics, due items) | `lib/services/tracker/*`, `lib/calendar/{ics,timezone}.ts`, `components/tracker/*`, `app/(app)/tracker`, `app/(app)/jobs/[id]/application` | `integration/tracker-applications`, `unit/tracker-ics`, e2e |
| FR-17 | Versioning & review (immutable submitted versions, compare, restore) | `lib/services/resume/versions.ts`, `lib/resume/diff.ts`, `lib/services/tracker/applications.ts` | `integration/resume-generate`, `integration/tracker-applications` |
| FR-18 | Outreach & application answers (placeholders, no invented contacts, revisions) | `lib/services/outreach/*`, `lib/outreach/*`, `app/(app)/studio/outreach`, `app/(app)/jobs/[id]/outreach` | `integration/studio-outreach`, `unit/studio-outreach` |
| FR-19 | International intelligence (country research, comparisons, dated/manual FX) | `lib/services/countries/index.ts`, `lib/research/comparison.ts`, `lib/services/fx.ts`, `app/(app)/companies/countries` | `integration/countries-comparison`, `unit/countries-comparison` |
| FR-20 | Product teardown (hypothesis rules, section regeneration, export) | `lib/services/teardown/index.ts`, `lib/research/teardown.ts`, `app/(app)/companies/teardowns` | `integration/teardown-artifacts`, `unit/teardown-rules` |
| FR-21 | Portfolio studio (redaction approval before export, stage claims stripped) | `lib/services/portfolio/*`, `lib/portfolio/*`, `app/(app)/studio/portfolio` | `integration/studio-portfolio`, `unit/studio-portfolio` |
| FR-22 | Mock interviews (sessions, evaluation, retry, self-review, transfer to plan) | `lib/services/mock/*`, `lib/mock/rubric.ts`, `app/(app)/interviews/practice` | `integration/studio-mock`, `unit/studio-mock` |
| FR-23 | Interview feedback (drafts only on request) | `lib/services/feedback/*`, `app/(app)/interviews/feedback` | `integration/studio-feedback` |
| FR-24 | Job discovery & alerts (employer boards, Adzuna, snippets never "confirmed", posting checks, saved searches, scheduler opt-in) | `lib/services/discover/*`, `lib/discover/*`, `lib/services/scheduler.ts`, `app/(app)/discover` | `integration/discover-flow`, `unit/discover-normalize` |
| FR-25 | Learning & career roadmap (gap aggregation, draft plans, no auto evidence) | `lib/services/learning/*`, `lib/learning/*`, `app/(app)/growth/*` | `integration/growth-learning`, `unit/growth-aggregate` |
| FR-26 | Application analytics (correct denominators, "Unavailable", CSV export, saved filters) | `lib/analytics/metrics.ts`, `app/(app)/tracker/analytics`; API `analytics/*` | `unit/analytics-metrics`, `integration/analytics-routes` |
| FR-27 | Offer comparison & negotiation (manual FX when unavailable, scenarios) | `lib/offers/compare.ts`, `lib/services/offers/*`, `app/(app)/tracker/offers` | `unit/offers-compare`, `integration/offers-routes`, e2e |
| FR-28 | Email/calendar & reminders (Google OAuth, encrypted tokens, confirm-before-write, Gmail suggestions, SMTP) | `lib/services/integrations/*`, `lib/integrations/*`, `components/integrations/*` | `integration/integrations-google`, `unit/integrations-google` |
| FR-29 | Career assistant & utilities (chat with citations, proposals→drafts, LinkedIn, screening answers, field values, document vault, red flags) | `lib/services/chat/*`, `lib/services/documents/*`, `lib/services/linkedin/*`, `lib/services/screening/*`, `components/vault/DocumentVault.tsx`, `app/(app)/growth/assistant` | `integration/chat-assistant`, `integration/vault-documents`, `integration/studio-linkedin-screening`, `integration/jobs-analysis` (red flags) |
| §12.3 | One-click "Prepare application" (parallel steps, partial completion, cancel, retry failed, idempotency, never auto-submit) | `lib/services/orchestrator.ts`, `components/run/RunPanel.tsx`; API `jobs/[id]/prepare`, `jobs/[id]/runs`, `runs/[id]/*` | `integration/orchestrator`, e2e |
| Platform | Local auth, settings/providers (encrypted keys, consent), usage & cost limit, privacy export/delete, health | `lib/auth.ts`, `lib/crypto.ts`, `lib/services/admin/*`, `components/settings/*`, `app/(app)/settings` | `integration/auth`, e2e |

## Known limitations

General
- **Live providers untested here** (see above). Real model output quality, search relevance and Google/SMTP delivery depend on your accounts.
- **Single-user, local app.** Built for one person on one computer. Multi-user hosting is possible (see README) but not the design goal.
- **Background work only runs while CareerOS is running** (scheduled searches, Gmail sync, email digests), and only after you opt in.
- **Cost figures are estimates** from public list prices and token counts.
- Dates in server-rendered pages use the server's locale formatting.

Profile
- Personal details found in an imported resume are suggested, never applied automatically. The full resume text, including contact details, is sent to your AI provider for extraction.
- Total experience rounds down to whole months.
- Raising a project's claimable stage needs a documented fact with an attachment, or an updated project status.

Jobs and resumes
- Requirement corrections mark the analysis stale. Scores update when you click "Recalculate scores" (no AI) or "Rerun matching".
- The country suggestion from the job location is a heuristic and always needs your confirmation. Until then, drafts use the generic profile.
- Changing a resume's locale relabels headings and reformats dates but does not respell text; a warning suggests regenerating.
- DOCX page count is not measured; the PDF is the page-count reference.

Research, interviews, tracker
- Company and country research is only as good as the sources the search provider returns. Facts are labelled with sources and dates; unknowns stay "unknown".
- An application has no location of its own; it uses the job's location.
- The tracker's duplicate panel shows likely duplicates and links to them; it never merges anything.
- A `.ics` file has no end time when the interview duration is unknown (allowed by the calendar standard).

Integrations
- Gmail sync reads message metadata only and matches on company domain or name. It suggests status changes; you confirm each one.
- Adzuna listings stay "unknown" until you check the posting, because they come from an aggregator.
- LinkedIn pages are never fetched (their terms forbid it). Paste the text instead.

Schema workarounds (data is stored, just in JSON columns rather than dedicated ones)
- Job match/eligibility overrides → `jobs.metadata`; interview question basis → `interview_plans.extras`; chat model/prompt version → hidden citation entry; mining/story model info → `ai_jobs` only; country jurisdiction → finding JSON.
