# CareerOS engineering conventions

Read this before writing code. The PRD is at `docs/PRD.md`.

## Stack
- Next.js 16 App Router + React 19 + TypeScript (strict), Tailwind CSS v4.
- SQLite via Drizzle ORM (`better-sqlite3`). Schema: `src/lib/db/schema.ts` (**read-only for feature work** — if a column is truly missing, use an existing JSON column or report the need).
- Zod v4 for validation. Anthropic/OpenAI provider adapters in `src/lib/ai/`.
- Tests: Vitest (`tests/unit`, `tests/integration`), Playwright e2e (`tests/e2e`).

## Directory ownership
- `src/lib/services/<area>/…` — domain logic (server-only). Pure helpers that need no DB go in `src/lib/<area>/` or a `pure.ts` so they are unit-testable.
- `src/app/api/…/route.ts` — thin authenticated route handlers.
- `src/app/(app)/…/page.tsx` — server component that calls `requireUser()` then renders a client component.
- `src/components/<area>/…` — client components for that area.
- Shared, do not modify without coordination: `src/lib/{db,ai,search,auth.ts,api.ts,crypto.ts,files.ts,errors.ts,util.ts,audit.ts,paths.ts}`, `src/lib/services/{context,stale,ownership,settings,jobStatus,companies,fx,scheduler}.ts`, `src/lib/scoring/*` (fit, keywords, spans), `src/lib/profile/rules.ts`, `src/lib/seed/*`, `src/components/ui/index.tsx`, `src/app/(app)/layout.tsx`, `src/app/(app)/jobs/[id]/layout.tsx`, `tests/setup.ts`, `tests/helpers.ts`, `package.json`.

## API routes
```ts
import { route, body, z } from "@/lib/api";
import { getOwned } from "@/lib/services/ownership";
import { schema } from "@/lib/db";

export const GET = route<{ id: string }>(async ({ user, params }) => {
  const job = getOwned(schema.jobs, params.id, user.id, "Job"); // 404 if not the user's
  return { job };
});
const Patch = z.object({ title: z.string().min(1).max(300) });
export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Patch);
  …
});
```
- Always scope every query by `userId` (use `getOwned` / `findOwned` for single rows). Never trust IDs from the client.
- Throw `AppError` helpers from `@/lib/errors` (`badRequest`, `notFound`, `conflict`, `notConfigured`). Errors become `{ error: { code, message, details } }`.
- File downloads: check ownership, then `fileResponse(buf, filename, mime)` from `@/lib/files`.
- Uploads: `const form = await req.formData(); const file = form.get("file") as File;` then `validateUpload(...)` and `saveUserFile(...)`.
- Long-running AI work from a route: either await it (most generation takes seconds–a minute; the UI shows a spinner) or start it without awaiting and persist status on the row (`status: running → succeeded/failed`) so the UI can poll. Never lose existing results on failure.

## AI calls
```ts
import { runStructured } from "@/lib/ai/run";
import { system, untrusted } from "@/lib/ai/prompts";
import { IdMap, loadApprovedContext, formatContextForPrompt } from "@/lib/services/context";

const ids = new IdMap();
const ctx = loadApprovedContext(userId);          // APPROVED facts only
const facts = formatContextForPrompt(ctx, ids);   // aliases EX1, PR1, EV1, SK1, ED1, CE1, ST1
const Out = z.object({ items: z.array(z.object({ text: z.string(), evidence: z.array(z.string()) })), unknowns: z.array(z.string()) });
const r = await runStructured(userId, {
  workflow: "outreach_draft",           // stable name; also the fixture key
  schemaName: "outreach_draft",
  system: system("Write …"),
  prompt: `${facts}\n\n${untrusted("job_description", jd)}`,
  schema: Out,
  fixtureInput: { …minimal structured input the fixture handler needs… },
}, {
  promptVersion: "outreach_draft@1", jobId,
  validate: (d) => d.items.flatMap((i) => ids.unknown(i.evidence, "EV").map((a) => `unknown evidence id ${a}`)),
});
const evidenceIds = ids.resolveAll(r.data.items[0].evidence);
```
- Schemas: use `.nullable()` not `.optional()`; no recursive schemas; avoid min/max constraints (they are stripped for the API but still validated locally).
- AI output is untrusted: validate IDs via `validate`, map aliases back with `ids.resolveAll`, and run deterministic checks in code. All scores and numeric comparisons are computed in code, never by the model.
- Wrap every piece of external/user-pasted content in `untrusted(label, text)`.
- Record `model` and `promptVersion` (from the run result) on every generated row.
- Never send personal identifiers (name/email/phone) to web search. `webSearch()` enforces this.
- If no provider is configured `runStructured` throws `provider_not_configured` (HTTP 424). The UI must show that state and the manual alternative.

### Test fixtures (required)
Every workflow you add needs a deterministic fixture handler in `src/lib/ai/fixtures/<area>.ts`:
```ts
export const handlers: FixtureHandlers = {
  outreach_draft: (input) => ({ items: [{ text: `Draft for ${input.company}`, evidence: input.evidenceAliases.slice(0, 1) }], unknowns: [] }),
};
```
Fixtures run only when `CAREEROS_FIXTURE_AI=1` in tests/e2e, and the UI shows a red "TEST MODE" banner. Fixture output must reference only aliases/IDs passed in `fixtureInput`, so pass what the handler needs (e.g. `evidenceAliases`, `requirementAliases`, `sourceIds`).

## Search, fetching and sources
- `webSearch(userId, query)` from `@/lib/search` — configured provider, cached, throws `provider_not_configured` when unavailable.
- `fetchReadable(url)` — SSRF-safe fetch + HTML → text (+ JSON-LD JobPosting). Never bypass logins/paywalls; on 401/403/login walls ask the user to paste text.
- `recordSource(userId, {...})` — persist sources. Source URLs must come from real retrieval or explicit user input. Store `isFixture: true` when the search provider `isFixture`.

## Shared deterministic helpers (already implemented — use them)
- `src/lib/scoring/fit.ts`: `computeFit`, `recommend`, `dedupeRequirements`, `requirementWeight`, `MATCH_VALUE`.
- `src/lib/scoring/keywords.ts`: `normalizeTerm`, `containsTerm`, `computeKeywordCoverage`, `KEYWORD_CATEGORIES`.
- `src/lib/scoring/spans.ts`: `locateQuote` (verify AI quotes → exact offsets), `buildSegments` (non-overlapping highlights).
- `src/lib/profile/rules.ts`: `STAGE_ORDER`, `maxClaimableStage`, `assertedStage`, `exceedsClaimableStage`, `parsePartialDate`, `experienceMonths`.
- `src/lib/services/fx.ts`: `getFxRate(base, quote)` (dated ECB rates via Frankfurter, null if unavailable → ask for a manual rate), `cachedRate`.
- `src/lib/services/settings.ts`: `getPreferences`, `getUserSettings`, `getScoringConfig`, `updateUserSettings`.
- `src/lib/seed/locales.ts`: `LOCALE_SEEDS`, `LOCALE_CODES` (US, UK, CA, DE, AE, SG, AU, IN, NL, GENERIC).

## Status, staleness, audit
- Per-job task status columns: `setJobTaskStatus(userId, jobId, "analysisStatus"|"resumeStatus"|"researchStatus"|"prepStatus", status)`.
- Tracker status: `setJobStatus`, `autoAdvanceJobStatus` (`src/lib/services/jobStatus.ts`). Never auto-set `ready`, `applied` or later.
- When approved evidence changes call `markProfileChanged(userId, evidenceIds)`; when a JD/location changes call `markJobChanged(userId, jobId)`. Nothing is deleted; refresh is explicit.
- `audit(userId, action, entityType, entityId, details)` for meaningful actions (no secrets/PII in details).
- Versioned artifacts: never update a generated version in place when it represents a snapshot (submitted resumes are immutable); edits create revisions or new versions; "restore" creates a new draft.

## UI
- Import from `@/components/ui`: `Button, ButtonLink, Field, Input, Textarea, Select, Checkbox, TagInput, PageHeader, Section, Tabs, TabPanel, Dialog, ConfirmDialog, Badge, TaskStatusBadge, ApprovalBadge, JobStatusBadge, StaleBadge, LoadingState, EmptyState, ErrorState, Notice, toast, KeyValue, CopyButton, Table, formatDate, FixtureLabel`.
- Client data: `useApi(url)` (SWR) and `api(url, { method, body })` from `@/lib/client/api`; `errorMessage(e)`.
- Every screen: loading, empty, error (with retry), partial-success and stale states; meaningful manual path when AI/search is unavailable. No mock or hard-coded data, no buttons without actions, no fake percentages.
- Accessibility: semantic headings (one h1 per page; the job workspace layout already renders the h1 — use h2 inside job tabs), labels for every input (`Field`), keyboard operable, text labels in addition to colour.
- Professional, compact, neutral. Desktop-first, readable on mobile.

## Tests
- Name files `tests/unit/<area>-*.test.ts` and `tests/integration/<area>-*.test.ts`.
- Helpers: `createTestUser()`, `actAs(token)`, `callRoute(handler, { method, body, params, url })` from `tests/helpers.ts`. Fixture AI is enabled automatically in Vitest. Each test file gets a fresh temp DB.
- Cover: happy path, ownership (another user gets 404), validation errors, provider-failure/manual fallback, and the FR acceptance criteria.
- Run only your files: `npx vitest run tests/unit/<area>-* tests/integration/<area>-*`.
