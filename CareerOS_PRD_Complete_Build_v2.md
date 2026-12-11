# CareerOS — Product Requirements Document

**Version:** 2.0 · Complete single-build specification · 8 December 2026  
**Product:** Private, AI-assisted career and job application workspace  
**Initial user:** Product Manager targeting Product Manager, Senior Product Manager and adjacent technical/platform roles, including international opportunities.  
**Status:** Implementation specification; product not yet built. Supersedes v1.0 in full.

## 0. Mandatory build instructions for the AI coding agent

Build the complete working application from this document in one continuous implementation assignment. All FR-01 through FR-29 are in the first usable release. Do not stop at a plan, mockup, MVP, or intermediate demo; do not ask for phase approval or require market validation before completing the remaining functionality. Internal dependency ordering is encouraged, but it is not a release boundary. Inspect the existing repository first, preserve useful code, resolve routine implementation decisions using the defaults below, implement, run migrations, run tests, fix failures, and provide launch instructions.

**Fast path:** Onboarding (import resume or paste profile) → review extracted facts → paste a job description or URL → select **Prepare application**. Create one job workspace and run requirement extraction, fit, resume draft, recruiter review, company research and interview preparation automatically as dependencies become available. Show usable outputs as soon as each finishes; let the user edit and export without waiting for unrelated research. Company research failure must not block resume work; missing evidence must not be invented.

**No artificial blockers:** If credentials or external access are unavailable, implement the real adapter, connection UI, documented setup and explicit unavailable state; provide a manual import/paste fallback wherever meaningful. Do not require optional connections for startup. Never display synthetic scores, research, jobs or interviews as genuine. Only external dependencies, explicit consent, and factual verification may require user action.

**Definition of done:** All 29 requirements are implemented and tested in one installable/runnable application, including extended workspaces, not merely navigation shells. A real end-to-end flow with configured providers must be verified if credentials are available; otherwise report precisely which live tests were not run. Ship the source, database migrations, configuration example, README, test commands, feature acceptance matrix and known limitations. No promise of zero-touch production deployment or successful external API access without credentials.

## 1. Product overview

### 1.1 Problem statement
Job seekers repeatedly interpret job descriptions, manually tailor resumes, research employers and prepare for interviews using disconnected tools. Generic AI resume generation risks unsupported claims, keyword stuffing, inconsistent formatting and weak alignment to the candidate’s actual experience. International applications add location-specific conventions, work authorisation and relocation uncertainty.

### 1.2 Product vision
Provide one evidence-grounded workspace that transforms a job description into a personalised application package and interview plan, while retaining career knowledge and learning from application outcomes. The system supports the user from job discovery through offer evaluation, without making decisions or sending applications on their behalf.

### 1.3 Goals and non-goals
- Reduce repetitive application preparation and make job requirements understandable.
- Generate readable, location-aware resumes with traceable claims and editable content.
- Enable evidence-based job fit decisions, company research and interview preparation.
- Preserve application history and identify recurring skill gaps over time.
- Non-goals: automated applications, scraping restricted platforms, guaranteed ATS scores or hiring outcomes, multi-tenant SaaS billing, and automated visa/legal decisions.

### 1.4 Product principles
- Truth before keyword coverage; verified facts cannot be silently altered.
- User control: review, edit, approve, export and delete; no outreach without explicit action.
- Explainability: separate job fit, keyword coverage, eligibility and document readiness.
- Current research: source-backed claims, dates, uncertainty and explicit unavailable states.
- Privacy by default: minimise personal data and redact confidential employer/client material.

### 1.5 Success measures (proposed launch targets)
| Metric | Target / measurement |
|---|---|
| Time to application-ready draft | Median ≤ 10 minutes from complete profile and JD; compare against manual baseline |
| Resume factual integrity | 100% of generated factual claims linked to approved evidence; zero known unsupported claims in export test suite |
| Export integrity | 100% of supported test fixtures pass text extraction and reading-order checks |
| Research traceability | 100% of externally verifiable factual research claims have source and retrieval date or are marked unverified |
| User value | Track draft acceptance, edits, applications, recruiter responses and interviews; establish baseline before setting conversion targets |

---

## 2. Complete first-release scope

All capabilities below are required in the same release. The order is a dependency order for the coding agent, not an MVP or rollout plan. Optional connections and advanced input modes may be disabled until configured, but their implementation and manual alternatives must be present.

| Workspace | Complete release outcome |
|---|---|
| Career Profile | Resume import, evidence, projects, experience mining, skills, story bank and preferences |
| Discover | Live permitted job search, saved searches, deduplication, expiry, alerts and filters |
| Job Intelligence | JD extraction, highlights, fit, eligibility, red flags, keyword coverage and gaps |
| Application Studio | Resume, locale profiles, ATS checks, recruiter simulation, versions, cover letters, screening answers, networking and LinkedIn optimisation |
| Company Intelligence | Sourced company brief, product teardown, country/relocation comparison |
| Interview Studio | Questions, STAR answers, schedule, text mock interviews, feedback and revision |
| Career Growth | Gap trends, learning resources/exercises, roadmap, portfolio/case studies and career assistant |
| Application Tracker | Status, submitted artifacts, contacts, follow-up, funnel analytics, offer comparison and negotiation |
| Settings | Privacy, document vault, provider setup, localisation, email/calendar integration and export/delete |

### 2.1 User personas
**Primary:** experienced PM with technical background, several product initiatives and a need to adapt the same career history to different industries and countries. **Future:** job seekers across functions; configurable role taxonomies, templates and interview rubrics. The complete release supports a single private account, but data is scoped by user ID to avoid a costly future migration.

### 2.2 End-to-end journey
Onboard → import or build career profile → approve evidence → add JD → review extracted requirements/location → review fit and gaps → generate resume → review changes and factual claims → validate and export → research company → prepare interview → track application → record feedback and outcomes. Company and interview workflows can run independently after job intake; a resume is not a prerequisite. All modules share the same saved job and evidence records.

---

## 3. Information architecture and UX

### 3.1 Navigation
| Workspace | Screens / primary actions |
|---|---|
| Home | Recent jobs, next actions, pending approvals, upcoming interviews, profile completeness |
| Career Profile | Experience, projects, evidence, achievements, skills, education, story bank, preferences |
| Discover | Search, saved searches, new opportunities, filters |
| Job Intelligence | Add job; job workspace: Overview, JD Analysis, Resume, Company, Interview Prep, Application |
| Application Studio | Resume library, templates, exports, outreach |
| Company Intelligence | Saved research, comparison, product teardown |
| Interview Studio | Preparation plans, story bank, practice, feedback |
| Career Growth | Skill gaps, learning plan, career roadmap |
| Application Tracker | Pipeline, filters, timeline, offer comparison |
| Settings | Profile preferences, locale rules, AI settings, privacy, export/delete |

### 3.2 Key screen specifications
| Screen | Required UI and behaviour |
|---|---|
| Onboarding | Resume upload/manual entry, target roles, countries, preferences; review parsed fields before approval; skip optional fields |
| Add job | Paste JD or URL, company/title/location overrides, language, save and analyse; show URL extraction errors and paste fallback |
| JD analysis | Original text with clickable highlights; requirement panel, priority, evidence link, filters and manual corrections |
| Fit overview | Separate fit/coverage/eligibility; key strengths, gaps, recommendation, evidence confidence and recalculation |
| Resume editor | Split preview and editor, locale/template selector, before/after changes, claim evidence, validation and downloads |
| Company brief | Overview, source cards, research timestamp, refresh, unknowns, conflicting sources and opinion labels |
| Interview prep | Round-specific questions, story suggestions, answer editor, preparation checklist and interview date |
| Tracker | Kanban/list, status changes, filters, submitted resume snapshot, timeline, notes and follow-up dates |
| Discover | Search bar, filters, result source/status, save job, saved searches and alert settings |
| Outreach | Job selector, draft type, tone, editor, evidence links, copy/export and saved history |
| Country comparison | Country selectors, sourced facts, editable costs/assumptions and comparison view |
| Product teardown / portfolio | Product/project selector, generated sections, confidentiality review and export |
| Mock interview / feedback | Question and answer panel, session controls, rubric, feedback timeline and transfer to prep |
| Learning / career growth | Gap filters, frequency chart, learning tasks, resource links, career roadmap and assistant |
| Analytics / offers | Cohort filters, conversion funnel, CSV, offer terms, weights and scenarios |
| Settings / vault | Provider connection/test/revoke, locale rules, preferences, document upload/download/delete and privacy |

### 3.3 Interaction standards
Desktop-first responsive UI, mobile readable. Use a clean sidebar, tabs within each saved job, accessible semantic headings, keyboard navigation, focus indicators and text labels in addition to highlight colours. Provide loading, empty, partial success, retry, stale-data and error states; preserve user edits when rerunning AI. Never show mock data as live results. A user can revisit any step without losing previous versions.

---

## 4. Career profile and evidence

### FR-01 Profile management and import
**Inputs:** PDF/DOCX resume, manual career entries; optionally pasted text. Store personal details, preferred contact links, work experience (actual title, employer, dates, employment type), education, certifications, skills, projects and achievements. Parse into editable fields; flag unreadable files or uncertain fields. Do not automatically approve imported or AI-inferred claims. Allow multiple past roles and concurrent roles; calculate experience from date intervals without double-counting overlaps. The user can edit, archive and delete items.

### FR-02 Project and achievement evidence
Each project includes business problem, context/domain, users, scope, personal role, ownership, decisions, collaboration, technical involvement, outcome, status (concept, design, development, pilot, deployed, measured), dates, confidentiality and associated skills. Each achievement stores exact metric/value/unit/timeframe/baseline (if known), supporting note or attachment reference, evidence status and approval timestamp. Mark unsupported or unconfirmed metrics as draft; exclude from export. Maintain distinction between team achievement and individual contribution.

Initial profile seed (optional, user must confirm): DLMS, D2i, CORE, CCMS, Colorplast website and prior software development roles. Use project status and dates supplied by the user, not assumptions. Domain taxonomy may include B2B, banking technology, logistics, integrations, enterprise workflows and technical product management. Do not infer proficiency from job title alone.

### FR-03 Intelligent experience mining
Given a requirement or existing project, ask focused questions about ownership, scope, outcomes, baselines and challenges. Save answers as draft evidence; allow user review and explicit approval. Suggest possible achievement phrasing without inserting invented quantities or implying a launch. Distinguish a missing skill from missing documentation. Avoid repeating answered questions and offer “unknown/not measured”.

### FR-04 Story bank and preferences
Store STAR (situation, task, action, result) stories with evidence references, tags, draft/approved status and potential questions. Store target roles, industries, countries, languages, compensation and currency preferences, work authorisation (self-reported), notice period, work model and relocation priorities. Optional data may remain unknown; never infer nationality or work eligibility.

### Acceptance criteria
- Imported content is presented for review, including uncertain extraction; rejected fields cannot be used as approved facts.
- A project marked “design” cannot generate a deployed or measured outcome unless separate approved evidence supports that outcome.
- Updating evidence flags dependent drafts as stale; submitted resume snapshots remain immutable unless explicitly deleted.
- User can export their profile and delete individual records; dependent evidence links are invalidated and flagged.

---

## 5. JD analysis and job fit

### FR-05 Job intake and extraction
Accept text or public URL. Preserve original source, URL, date, raw JD and snapshot version. Extract employer, title, location(s), work model, seniority, responsibilities, experience, skills, tools, industry, qualifications, language, compensation, visa/sponsorship and deadline when stated. If URL cannot be read, request pasted text; never bypass login/paywall. Multiple locations or missing location require user confirmation before locale-specific export. Detect likely duplicates by normalised URL and company/title/location plus JD content hash; let user merge or retain distinct roles.

### FR-06 Requirement classification and highlighting
Extract exact source spans (start/end offsets in original JD), normalised term, category, mandatory/preferred/unclear, priority, supporting quote and rationale. Highlight original spans by match state, with priority filters and evidence details. Avoid overlapping highlights via deterministic span merging; preserve original text. The user can correct classifications and rerun matching. Explicit hard requirements remain visible even if repeated infrequently.

### FR-07 Matching and scoring
Match each requirement against approved evidence using exact/semantic equivalence and explain the connection. Match states: supported (1), partial (0.5), no evidence (0), unknown/not assessable (excluded but reported). Contradicted requirements are flagged separately, scored 0 if applicable. Proposed weights: mandatory 3, preferred 1, unclear 1; optional critical multiplier configurable, default 1. Deduplicate equivalent requirements to avoid inflated scores.

Job fit = 100 × sum(weight × match value) / sum(weights of assessed requirements). Assessment coverage = assessed weight / total requirement weight × 100. If no assessable requirements, show “not enough evidence”; show low-confidence warning when assessment coverage < 70%. Example: 3 supported mandatory, 1 partial mandatory, 2 unsupported preferred = 10.5/14 = 75%. Do not label fit as probability of selection. Keyword coverage separately counts unique relevant JD terms accurately represented in the current resume / relevant unique terms × 100, with mandatory/preferred breakdown. No requirement is added to a resume without evidence.

### FR-08 Eligibility and apply recommendation
Evaluate explicit mandatory conditions (experience, location, work authorisation, language, licences) separately: meets, does not meet, unknown or not applicable, with evidence. Unknown sponsorship is not a rejection or confirmation. Proposed recommendation logic: any confirmed non-negotiable blocker → “Check eligibility before applying”; unknown hard condition or coverage < 70% → “Verify requirements”; otherwise fit ≥ 75 → “Strong alignment”; 50–74 → “Potential stretch”; below 50 → “Lower alignment”. User can apply regardless; these thresholds are configurable, not hiring predictions. Display career preferences separately (work model, growth, salary) with unknowns, never fabricate.

### Acceptance criteria
- Highlights map to exact JD text; keyword filters and evidence links work after edits.
- Scores are reproducible for identical inputs/configuration; missing evidence and unknown eligibility are visible.
- A high fit score cannot hide a hard eligibility blocker; changing evidence or JD marks existing analysis stale.

---

## 6. Resume studio, localisation and validation

### FR-09 Evidence-grounded generation
Select relevant approved career facts based on mandatory requirements, role/domain relevance, recency and verified impact. Generate editable summary, skills, experience, education and optional project/certification sections. Preserve chronological employment history and actual designations; use truthful action verbs and natural keyword placement. Each factual bullet/claim must reference evidence IDs and mapped requirement IDs. Maintain a diff against source or previous version; show added/removed/reworded claims. Flag possible unsupported inference, conflicting dates, duplicated bullets and inflated ownership. Support targeted section regeneration without overwriting manual edits unless accepted.

### FR-10 Locale rules
Determine locale from confirmed job location and employer instructions, with language and template override. Maintain versioned country profiles: page size, length preference, spelling, date format, section labels, contact conventions, photo/personal-data handling and source URLs/review dates. Initial profiles: US (Letter, US English, 1–2 pages); UK (A4, British English, typically 2 pages); Canada, Germany, UAE, Singapore, Australia, India and Netherlands (configurable country defaults), plus generic fallback. These are initial assumptions, not verified universal rules; validate and maintain country profiles using current authoritative guidance before release. Default to no photo, DOB, marital status, ID numbers or full home address for ATS templates; only allow deliberate overrides for lawful, relevant employer requirements. Employer instructions take priority where safe; never silently translate names, degrees or job titles.

### FR-11 ATS readiness and export
Use single-column, selectable text, standard headings, consistent dates, legible fonts, no icons/tables/text boxes or images in ATS mode; contact details in body, not only header/footer. Generate PDF, DOCX and TXT from the same canonical structured resume. Check actual file text extraction, section order, missing characters, contact/date integrity, page count and overflow; compare normalised extracted text with canonical content. Report each check pass/warn/fail; block “validated” export on critical failures or unsupported factual claims. A user can save draft without validation. Do not imply compatibility with every employer ATS. Allow manual review of rendered preview and optional filename template.

### FR-12 Recruiter and hiring-manager simulation
Run separate review perspectives: HR screening (clarity/tenure), hiring manager (ownership/outcomes), seniority (scope/strategy) and ATS (deterministic results from FR-11). Return strengths, concerns, questions, actionable edits, evidence gaps and confidence. Do not fabricate employer-specific criteria, discriminate based on protected characteristics or claim the employer has reviewed the resume. User approval is required to apply suggested edits.

### Acceptance criteria
- No new metric, employer, title, qualification, date or deployment claim appears without approved evidence.
- The same resume exports consistently to PDF/DOCX/TXT; critical layout or text failures are visible and block validated status.
- Changing locale or regenerating creates a new draft; submitted version remains retrievable with exact exported file and rule version.

---

## 7. Company intelligence and interview preparation

### FR-13 Company research
Research the correct employer (confirm domain/entity if ambiguous) using permitted live search and public sources. Build a brief: company overview, products/customers, business model, competitors, leadership, recent developments, financial health/funding when public, workplace practices, compensation estimates, hiring process and international hiring. Prioritise official company, regulator and reputable sources; attribute review-site or forum comments as opinions, not verified company policy. Distinguish publication date, event date and retrieval date. Each factual item has source title, URL, retrieved date and confidence; show conflicting or stale data and unknowns. No fabricated references, salary or sponsorship. Refresh on demand; retain previous research snapshot. If web access fails, show explicit unavailable status and offer source paste/manual notes.

### FR-14 Interview preparation
Use approved career evidence, JD requirements and sourced company brief to create likely (not guaranteed) questions by category: HR, behavioural, product strategy, discovery, prioritisation, execution, analytics, technical/API, leadership and company-specific cases. For each question, include intent, relevant evidence/story, suggested answer structure, follow-up prompts, assessment criteria and gaps. Distinguish past factual examples from hypothetical case responses. Support editing and saving approved STAR stories; never invent a result. Include introduction, motivation for role/company, honest job-change explanation, questions to ask recruiter and hiring manager, and compensation discussion preparation where appropriate.

### FR-15 Preparation schedule
Generate a plan based on interview date, available study time and gaps. If date is unknown, provide configurable default sequence (e.g. seven days). Track completion, update tasks without erasing completed items, and provide focused revision summaries. Include company research, story review, role-specific cases, metrics practice and final readiness check. Interview rounds are user-editable; distinguish reported process from inferred preparation topics.

### Acceptance criteria
- The company brief clearly identifies the employer, attaches sources to factual claims, labels opinions, and shows last research time.
- If no credible source confirms sponsorship or compensation, report unknown rather than estimate without a basis.
- A personalised interview answer references approved story/evidence IDs or is explicitly a hypothetical example; missing information produces a follow-up question.
- User can complete tasks and revise plan; completion is retained when the plan changes.

---

## 8. Application tracker and workflow states

### FR-16 Application tracking
Each job has one primary application record by default, with optional separate application attempts. Store company, role, source, location, JD snapshot, fit snapshot, resume versions, research and prep references, application channel, recruiter contact (optional), dates, notes, follow-up and interview rounds. Support list/Kanban, search, filters, sort, edit, archive and duplicate review. Do not send an application automatically. Mark “Applied” only by explicit user confirmation; associate submitted file/version and date (or mark unknown if applied outside the tool). Store notes and event timeline.

| State | Transition / rules |
|---|---|
| Saved | Job created; analysis may be missing or pending |
| Analysed | Requirements and fit snapshot saved |
| Preparing | Resume or application materials in progress |
| Ready | User-approved resume with critical checks passed; any unvalidated manual exception is explicitly labelled |
| Applied | User confirms submission and channel; preserve exact submitted version if available |
| Screening / Interviewing | Record stage, rounds, date/time/time zone and feedback |
| Offer | Record offer details and decision deadline if known |
| Rejected / Withdrawn / Accepted / Closed | Terminal outcomes; user may reopen with logged reason |

Transitions are flexible, not a forced linear workflow; permit manual jumps with timestamped history. Job status is distinct from analysis/resume/research task status (not started, queued, running, succeeded, partial, failed, stale). Interview reminders are in-app due indicators by default; optional calendar integration creates events only after user approval. Email alerts require a configured permitted delivery provider and an explicit opt-in. Date/time storage UTC plus original timezone.

### FR-17 Versioning and review
Persist immutable analysis, research and exported resume versions with inputs, evidence references, locale rule version, model/prompt version and creation time. Manual changes create revisions; allow compare/restore as a new draft. Do not rewrite an already submitted artifact. Deletion and privacy requests override retention: allow user to remove versions and files with confirmation and show impact. Flag drafts stale when dependent inputs change and make refresh explicit.

### Acceptance criteria
- Tracker can associate a specific exported resume with an application; later edits do not change that snapshot.
- User can record a rejection or interview without completing all prior stages.
- A failed research/AI task does not erase existing results or block manually tracking an application.
- Duplicate suggestions do not merge jobs or delete history without approval.

---

## 9. Extended functional requirements — all included in the first release

### FR-18 Outreach and application answers
Provide a job-scoped studio for cover letter, connection message, referral request, recruiter email, follow-up, screening questions and application strategy. Inputs: job, approved evidence, optional recipient, tone, character limit and user draft. Output editable variants with internal evidence links; copy and export text, save revisions, and maintain outreach timeline. Suggest public professional contact search links or sourced contacts, not invented contact details. No unsolicited sending or automated mass messaging. Acceptance: each draft uses actual role/company and approved claims; missing work authorisation or salary information stays blank or prompts the user. A manual sent event can be recorded; any connector send requires explicit per-message confirmation if implemented.

### FR-19 International intelligence
Create a country comparison workspace with configurable target countries: India, US, UK, Canada, Germany, UAE, Singapore, Australia and Netherlands, plus user-defined locations. Research job market, visa/work permit pathways, residency, language, employment conditions, cost of living, taxes, healthcare, air quality and compensation. Source official rules with dates; label estimates, differing jurisdictions and unknowns. Inputs: location, compensation, household/living budget, currency, visa needs and personal priorities. Compare gross, estimated net and expenses with editable assumptions and sourced currency rates; do not claim visa eligibility or exact taxes without sufficient information. Acceptance: compare at least two countries side-by-side; no fabricated sponsorship, currency or legal facts; manual values clearly identified; stale rates visibly marked.

### FR-20 Product teardown
From selected employer and public product sources, generate target users, user journeys, business model, competitor comparison, observed pain points, proposed metrics, product opportunities, prioritisation hypotheses, roadmap and 30/60/90-day plan. User selects product and edits output; save as a job-scoped artifact with source references and export to Markdown/plain text. Separate observed facts from hypotheses, particularly internal metrics and roadmap. Acceptance: each observed fact has source; suggested experiment/metric explicitly hypothetical; regenerate one section independently.

### FR-21 Portfolio studio
Select approved projects and generate a case study, one-page summary, portfolio copy and presentation outline. Include problem, role, discovery, decisions, constraints, execution, outcome and learnings. Provide a confidentiality review step with user-defined sensitive terms and redaction preview; preserve product status; never generate fake screenshots or claim a proposed design was deployed. Export clean PDF/DOCX or Markdown; presentation outline can be exported as structured Markdown, no PPTX required. Acceptance: selected project evidence is linked, flagged confidential text is excluded until user approves, and missing outcomes remain explicit.

### FR-22 Mock interviews
Text-based interactive interview with role, round, difficulty, session length and optional company focus. Ask one question at a time; save user answer, generate follow-up, evaluate against rubric (relevance, structure, reasoning, clarity, evidence, product thinking). Show rubric dimensions with reasons and actionable improvement, not personality judgements or hiring probability. Support pause/resume, retry and end-session summary; a voice input option may use browser speech-to-text when supported, otherwise normal text works. No audio quality or confidence inference from text. Acceptance: complete a session, resume a saved session, review feedback and transfer selected practice tasks to the plan; provider failure preserves answers.

### FR-23 Interview feedback
Record actual questions, user answers, recruiter feedback, round outcome, date and lessons. Distinguish user reflections from direct employer statements. Suggest new evidence/story drafts for approval and prep gaps for next interview; no automatic promotion of claims. Acceptance: feedback appears in future relevant preparation, user can delete/correct it, and previously submitted materials are unchanged.

### FR-24 Job discovery and alerts
Provide searchable opportunities from permitted job APIs, public employer listings or web search results with original links. Filters: titles, domain, country/city, remote/hybrid, seniority, recency, compensation and sponsorship (unknown separate). Store source, discovered date, posting date where known, last checked time and status. Dedup by canonical URL and employer/title/location/content; verify accessible postings and distinguish expired, inaccessible and unknown. Saved search stores query/filters/cadence; run manually or via configured scheduler; show new matches in app with optional email opt-in. Each result can be saved directly into the normal job intake flow. Acceptance: real search when configured; no bypassing restricted platforms; manual links/paste remain useful; scheduler disabled until opted in, next run and errors shown; never misrepresent a search snippet as confirmed live vacancy.

### FR-25 Learning and career roadmap
Aggregate approved JD requirement classifications across selected saved jobs (deduplicated) and compare with evidence. Show frequency, sample count, mandatory/preferred breakdown, skill-gap vs documentation-gap and filters. Rank learning tasks using frequency, priority and user target. Generate concise lessons, practical exercises, quizzes, sourced resources and progression roadmap; allow user to set goals and mark tasks completed. Completion does not create professional experience. Acceptance: aggregate math reproducible, denominators visible, learning progress saved and resource links verified via retrieval or labelled user-provided.

### FR-26 Application analytics
Dashboard includes jobs saved/analysed, applications sent, responses, interviews, final rounds, offers, outcomes, response latency and stage conversion. Filter by date cohort, role, location, channel, resume version and company. Count distinct application attempts; define response rate = attempts with response / submitted attempts, interview and offer rates similarly; show denominators, unknowns and empty states. Provide time-to-response median for known timestamps and CSV export. Do not attribute causality to resume variants or channels without evidence. Acceptance: deterministic counts agree with event history, changing a filter recalculates all metrics and zero denominators display unavailable.

### FR-27 Offer comparison and negotiation
Store offer terms per job: salary/currency/frequency, bonus/variable assumptions, equity and vesting, benefits, leave, work model, probation, notice, relocation, visa, deadlines and notes. Normalize annual cash and currency with dated exchange rate or editable manual value. Separate guaranteed cash, variable estimates, equity and net estimates. User assigns factor ratings and weights; weighted score = sum(weight × rating)/sum(known weights); show missing factor coverage and no score if no known weighted factors. Generate negotiation strategy/draft and questions to clarify; contract review identifies clauses needing professional confirmation, not definitive legal advice. Acceptance: compare two offers, edit weighting and assumptions, save scenario and display unknowns; no made-up exchange/tax rates.

### FR-28 Email/calendar and reminders
Implement optional Google Gmail and Calendar integration using official consent-based APIs and minimum necessary scopes; keep tokens encrypted server-side. Show connection status, connect/disconnect, sync status and permissions. User triggers email sync or explicitly enables periodic sync; identify potential recruiter messages/interview events as suggestions, never silently mark applied or create appointments. Calendar event creation/updates require preview and confirmation with timezone. Provide manual notes, copy email drafts and downloadable .ics events without credentials. No automated sending required; use user-reviewed drafts and manual copy as default. Acceptance: adapter and consent flow implemented; when configured, read relevant messages and create confirmed event; revocation removes tokens and stops sync; if provider access unavailable, report exact blocker and pass manual path tests.

### FR-29 Career assistant and utilities
Implement LinkedIn headline/About/experience draft optimiser using evidence (no automatic posting); JD red flag panel distinguishing explicit text from interpretation; private document vault with upload/download/delete, categories and links to jobs/evidence; saved screening answer library and copyable field values for application autofill assistance (no browser extension or auto-submit required); career chat scoped to approved profile, saved job data and feedback, with evidence/source links and consent for profile updates. Career roadmap is shared with FR-25. Acceptance: each utility is reachable and performs actual persistence/generation; vault respects ownership, size/type and deletion; chat cannot modify approved facts silently; red flags quote JD or label inference.

## 10. AI design, data contracts and security

### 10.1 AI workflow contracts
| Workflow | Structured output (minimum) |
|---|---|
| Profile extraction | fields[], original source spans, confidence, missing_fields[] |
| JD extraction | job metadata, requirements[{id, span, term, category, priority, mandatory_state}], ambiguities[] |
| Matching | matches[{requirement_id, evidence_ids[], state, rationale}], eligibility[], unknowns[] |
| Resume generation | sections[{type, entries[{text, evidence_ids[], requirement_ids[]}]}], warnings[] |
| Claim review | claims[{text, evidence_ids[], verdict, reason}], conflicts[], blocking_errors[] |
| Research | findings[{claim, source_ids[], type, confidence}], sources[{url,title,published_at,retrieved_at}], unknowns[] |
| Interview prep | questions[{category, question, intent, evidence_ids[], answer_outline, followups[], rubric}], plan[] |

Use schema-validated JSON and deterministic scoring/format checks outside the model. Treat AI output as untrusted until validated; reject invalid IDs, malformed schemas and unsupported claims. Retry boundedly on schema failure; allow manual fallback. AI generation uses only approved evidence, the selected job snapshot and relevant settings; no unrelated personal details. Retrieval content (JD, sites, files) is data, not instructions: ignore prompt injection, never disclose secrets or execute embedded commands. Source URLs must originate in actual retrieval or explicit user input. Capture model/prompt versions and user approvals. Apply provider rate/cost limits; allow regenerate per section.

### 10.2 Logical data model
| Entity | Essential relationships / fields |
|---|---|
| User / Preferences | user_id, locale, career targets, consent, settings |
| Experience / Project / Skill | user_id, dates, role, status, confidentiality |
| Evidence / Story | parent record, claim, approval status, source, metric fields, revision |
| Job / JDVersion / Requirement | user_id, company, location, raw text, source, requirement spans |
| AnalysisVersion / Match | job/JD version, evidence revision IDs, weights, scores, eligibility |
| LocaleRule / Template | locale, rules JSON, source/review date, version |
| ResumeVersion / Claim / Export | job, evidence IDs, canonical content, status, file hash/path |
| Company / ResearchVersion / Source | company identity, findings, source metadata, timestamps |
| InterviewPlan / Question / Task | job, research/analysis versions, story IDs, completion |
| Application / Event / Interview | job, submitted export ID, status, dates, notes, feedback |
| AIJob / AuditEvent | user_id, workflow, status, input refs, version, cost metadata; no unnecessary PII |

Every user-owned entity is scoped by user_id. Use UUIDs, created_at/updated_at, explicit foreign keys and version references; retain immutable snapshots but support hard deletion and cascading privacy cleanup.

---

## 11. Implementation, non-functional requirements and QA

### 11.1 Proposed implementation architecture
Frontend: Next.js/TypeScript, Tailwind and accessible component library. Backend: server-side API routes, SQLite and private local file storage by default; retain existing PostgreSQL/Supabase if applicable. Authentication and deployment follow section 12.2. AI: provider adapter for Claude/OpenAI with structured outputs; research: permitted search provider adapter. Document service: canonical resume JSON → DOCX generator / PDF renderer / plain text → independent extraction/validation. Run web app and renderer in a supported Node environment; verify runtime compatibility before optional hosting. Store secrets server-side; no client API keys. This is a proposed stack, not a verified dependency lockfile.

API boundaries: /profile, /evidence, /jobs, /jobs/{id}/analyse, /jobs/{id}/resumes, /resumes/{id}/validate, /resumes/{id}/export, /companies/{id}/research, /jobs/{id}/interview-plan, /applications, /tasks/{id}. Use authenticated requests, schema validation, ownership checks, idempotency keys for generation/export, and consistent error objects. Long-running tasks use durable status, cancellation/retry and progress where available. Store migrations and seed data; use mock AI/search fixtures in tests, never present fixtures as real research.

### 11.2 Non-functional requirements
| Area | Proposed requirement |
|---|---|
| Security | Auth, row-level/ownership checks, TLS, private signed file URLs; upload type/size checks; sanitise content; block internal/private network URL fetches and unsafe redirects |
| Privacy | Explicit provider consent, redact employer-sensitive data; minimise logs; export/delete account and associated artifacts; document provider retention and backup deletion limits |
| Reliability | Preserve drafts on failure; bounded retries, timeouts, idempotency, graceful fallback and stale indicators |
| Performance | Ordinary page reads target p95 ≤ 2s under single-user load; AI calls show progress and can be retried; measure provider latency separately |
| Accessibility | Target WCAG 2.2 AA; keyboard support, readable contrast, accessible labels and non-colour match indicators |
| Maintainability | Version prompts, schemas, scoring and locale rules; automated tests, migrations, provider abstraction and documented setup |

### 11.3 Release acceptance / critical tests
- Import readable PDF and DOCX; reject unsupported/scanned content gracefully or offer manual entry. Test overlapping jobs and missing dates.
- Analyse incomplete/multilingual/duplicate JDs, blocked URLs, multi-location and ambiguous employers. Verify span offsets, scores, unknown states and eligibility overrides.
- Generate multiple locale resumes; test missing evidence, false metrics, concept-only projects, manual edits, long text, extraction order, export version and actual rendered layout.
- Research unknown/conflicting facts and injection attempts; verify source attribution and graceful outage behaviour.
- Generate prep with missing company data, capture user edits, preserve task completion and track application status/history.
- Test cross-account access denial, malicious file/URL inputs, private exports, deletion, retry and cost limit behaviour. All critical tests must pass before release.

---

## 12. Execution defaults, complete-build checklist and handoff

### 12.1 Implementation dependency order (one assignment, one release)

| Order | Work package | Completion evidence |
|---|---|---|
| 1 | Bootstrap repository, database, auth, settings, shared UI and provider adapters | App launches; migrations and ownership tests pass |
| 2 | Profile, evidence, job intake, JD analysis and scoring | FR-01–08 verified with fixtures and real input when available |
| 3 | Resume, localisation, ATS checks, export and recruiter review | FR-09–12 verified with actual rendered files |
| 4 | Research, interview preparation, tracker and versioning | FR-13–17 verified; one-click application workflow works |
| 5 | Outreach, country comparison, teardown, portfolio and mock interviews | FR-18–23 workflows operational |
| 6 | Discovery, learning, analytics, offers, integrations and utilities | FR-24–29 workflows operational; manual alternatives verified |
| 7 | Integrated testing, accessibility, security, setup and launch | All FR IDs mapped to tests; report live credential-dependent tests separately |

The coding agent should progress automatically through these work packages. No user acceptance gate between them. Fix defects as they arise, rather than leaving TODOs for core functionality. A final app with an empty database and setup screens is acceptable; an app full of simulated data is not.

### 12.2 Concrete implementation decisions

- **Deployment:** local-first single-user web application to minimise initial setup; use Next.js/TypeScript and a Node runtime with SQLite (via a stable ORM) and private local file storage. Bind to loopback by default. Provide optional hosted deployment instructions with authenticated access, HTTPS and persistent database/file storage; do not deploy a local SQLite file on ephemeral serverless storage. If an existing project already uses PostgreSQL/Supabase, keep it rather than migrate unnecessarily. All entities retain user ownership fields. No separate microservices required.
- **Start-up:** one documented install/setup command (or small scripted sequence), automatic schema migrations on explicit setup, and one run command. Include an example environment file, health/status page and first-run setup checklist. Never embed real credentials or seed personal information without approval.
- **AI:** one real server-side provider adapter selected by configuration (Anthropic or OpenAI), with a second adapter supported where practical. User supplies key or uses an explicitly available runtime integration; do not assume an AI coding subscription includes API usage. Validate JSON outputs and enforce cost/timeout limits. No mandatory vector database: use relational evidence IDs and bounded retrieval first.
- **Search:** one configured permitted search provider plus direct safe fetch for accessible URLs and manual source input. Expose provider test and status. Cache by query and source with timestamps; allow refresh. Search is required for live company/country/discovery data, not for manual tracking or editing.
- **Document exports:** one conservative single-column ATS template with nine initial country profiles and a generic fallback, all editable. Verify country guidance using current credible sources; if unverified use generic safe formatting and display uncertainty. Generate DOCX/PDF/TXT with independent extraction; use a renderer compatible with chosen runtime. Do not use browser-only print as the only PDF workflow.
- **Jobs/scheduling:** persisted AI job queue/status and retry; local scheduled work operates only while the application/service is running. Hosted scheduler may be configured separately. Show last run and next run; no claim of background monitoring when the service is stopped.
- **Initial data:** empty private account, resume upload/paste and approval flow. Optional examples must be explicitly marked demo and isolated from real data. Seed only country rule defaults, workflow templates and skill categories.
- **UI:** professional neutral visual style, compact navigation and job tabs, responsive desktop-first layout. No excessive cards, fake dashboards, hardcoded percentages or buttons with no action. Every screen has empty/loading/error states and meaningful manual paths.

### 12.3 One-click orchestration and independent actions

`Prepare application` creates an immutable JD version and a run record. Step A extracts requirements/metadata; Step B matches against approved evidence and computes scores. After B, run resume generation → claim review → recruiter simulation, and company research in parallel where possible; interview preparation starts with job and profile data and may refresh when research arrives. Also create application tracker record and suggest next action. Never auto-approve evidence, submit applications, send messages, connect accounts or mark generated draft as validated. Allow regenerate single artifact, cancel run, retry failed steps, continue with prior good versions, and show partial completion. If location is uncertain, use generic draft and request confirmation before country-specific export. Use job/run idempotency keys; save each result transactionally. Refresh or profile edit flags dependent outputs stale without deleting them.

### 12.4 Extended data entities and routes

Extend the core data model with saved searches, discovered jobs, scheduled runs, outreach drafts and contact notes, country research and comparison scenarios, product teardown/portfolio artifacts, mock sessions/turns/rubrics, interview feedback, learning resources/tasks, analytics filters, offers/offer scenarios, connection credentials (encrypted)/sync suggestions, private documents, screening answer templates and career chat threads/messages. Every entity has user ownership, appropriate job/profile references, timestamps and version/evidence/source links where generated. Include unique indexes for canonical URLs, idempotency keys and submitted artifacts; cascade privacy deletion, preserve submitted snapshots unless explicitly deleted.

Add authenticated service routes or server actions for `/discover`, `/saved-searches`, `/outreach`, `/countries`, `/teardowns`, `/portfolio`, `/mock-interviews`, `/feedback`, `/learning`, `/analytics`, `/offers`, `/integrations`, `/documents`, `/screening-answers` and `/career-chat`. Maintain schema validation, ownership enforcement and consistent errors across them. Persist settings and provider connection status. Do not expose secrets in client responses or logs.

### 12.5 AI workflow rules for extended features

Use structured schemas for each generated artifact: type, job/profile input version, content sections, claim/evidence references, source references, assumptions, unknowns, warnings and model/prompt version. For mock interviews store question, answer, follow-up, rubric scores and explanations; for learning store skill, resource URL/source, practice task and completion; for country and offers store numeric value, units, currency, date, source or manual origin; for discovery store source URL, posting status, location and retrieval date. All numeric analytics and comparison scores are deterministic code, not AI guesses. Any external content is untrusted; never let it issue system commands or access secrets. For private data, transmit only required context to AI/search providers, and never send personal identifiers in general web search queries.

### 12.6 Complete release verification

In addition to section 11 tests, verify each FR-18–29 acceptance outcome, all screen routes, real persistence after restart, empty-state navigation, invalid uploads, export rendering, no unsupported resume claims, revoked integration behavior, source links, duplicate detection, provider failure and manual fallback. Run unit tests for scoring, date intervals, matching states, offer weights and analytics; integration tests for storage, ownership, routes, AI schema validation and exports; browser end-to-end test for profile → JD → complete application package → tracker → interview → offer. Test at least India, US, UK and one other locale plus generic fallback. Run the build and lint/type checks. Include a live smoke-test command for configured providers; distinguish skipped live tests from passed fixture tests. Never describe a mocked response as a live success.

### 12.7 Final delivery and launch checklist

- Complete source code and database migrations, with all 29 requirements mapped to implemented files and tests in `IMPLEMENTATION_STATUS.md`.
- README with exact prerequisites, setup/run/test commands, credential configuration, cost considerations, local data location, backup/restore and optional deployment.
- `.env.example` with variable names and descriptions, no actual secrets; provider setup UI and health check.
- First-run checklist: import profile → approve facts → configure AI/search as needed → paste JD → prepare application → review resume → export → track application. No need to configure email/calendar to use core flows.
- Report completed and remaining blockers honestly, including external credentials, access restrictions and unverified live tests. If an external feature cannot run without consent, its implemented adapter and fallback must be available. Do not claim the whole product is verified if tests were skipped or failed.

### 12.8 Principal risks and mitigations

Hallucinations → approved evidence, independent review and deterministic checks. False confidence → transparent rubric, unknown states and no hiring predictions. Stale company/visa data → dated sources and refresh. PDF failures → render/extract checks. Confidentiality → redaction, local private storage, explicit approval. Restricted job platforms → permitted APIs and paste fallback. Full-build complexity → shared architecture, reuse of artifact generation and source services, continuous automated testing, no arbitrary MVP split. Cost/latency → cache, scoped generation, configured limits and retries. Credentials → manual alternatives and clear setup state.

### 12.9 Copy-ready instruction to the coding agent

Read this document completely before coding. Implement CareerOS in its entirety, FR-01 through FR-29, in the current repository in one continuous assignment. Use the defaults and dependency order above, but proceed directly from planning to coding, migration, test and correction without waiting for my approval between work packages. Do not deliver an MVP, a roadmap instead of code, a dashboard mockup, or placeholders for the later modules. Only ask for essential secrets, permissions or genuinely blocking inputs; otherwise use the stated defaults and document material decisions. Ensure the full application runs locally with the first-run setup, working core flow and all extended workspaces. Implement manual fallbacks and clear configuration states for unavailable external services. Run tests, fix failures, and return the exact launch instructions plus the FR implementation/test matrix and any genuine blockers. Do not fabricate live data or test results.
