# CareerOS

A private, local-first workspace for a job search. It keeps your career facts in one place,
reads job descriptions, scores your fit, drafts tailored resumes that only use facts you approved,
researches companies with real sources, prepares you for interviews, and tracks every application.

- Runs on your own computer. Your data stays in one local folder.
- AI and web search are optional. You bring your own keys. Without them, every screen still works
  manually and clearly says what is unavailable.
- AI never invents facts. Drafts only use career evidence you approved, and every claim is checked.
- Nothing is submitted, sent or approved for you.

Full feature list and status: [`IMPLEMENTATION_STATUS.md`](IMPLEMENTATION_STATUS.md). Product spec: [`docs/PRD.md`](docs/PRD.md).

---

## 1. What you need

| Requirement | Notes |
|---|---|
| Node.js **20.9 or newer** (22 LTS recommended) | `node -v` to check |
| npm 10+ | comes with Node.js |
| A C/C++ build toolchain *only if* `better-sqlite3` has no prebuilt binary for your platform | macOS: Xcode Command Line Tools; Windows: "Desktop development with C++"; Linux: `build-essential python3` |
| Optional: an Anthropic, OpenAI **or** Groq API key (Groq has a free tier) | for AI drafting, analysis and reviews |
| Optional: a Tavily **or** Brave Search key (or use Anthropic web search) | for company research and country research |
| Optional: Adzuna app ID/key | for job discovery |
| Optional: Google OAuth client | for Google Calendar events and Gmail status suggestions |
| Optional: SMTP account | for email reminders/digests |

## 2. Set up and run

```bash
git clone <this repo> careeros
```

```bash
cd careeros
```

```bash
npm install
```

```bash
npm run setup
```

`npm run setup` creates `.env.local` with a fresh random `APP_SECRET`, creates the `data/` folder,
and prepares the database. Then start the app:

```bash
npm run dev
```

Open <http://127.0.0.1:3000>. The first visit asks you to create your local account
(email + password, stored only on this computer).

For a faster, production-style run:

```bash
npm run build
```

```bash
npm start
```

The server listens on `127.0.0.1` only, so other devices on your network cannot reach it.

## 3. Add credentials (optional)

Easiest: open **Settings → AI & search providers**, paste a key, tick the consent box, **Save**, then **Test**.
Keys saved there are encrypted with `APP_SECRET` and never shown again.

Or put them in `.env.local` (see [`.env.example`](.env.example) for every option):

| Feature | Variables | Where to get it |
|---|---|---|
| AI (Anthropic, default model `claude-opus-5-5`) | `ANTHROPIC_API_KEY` (or `ANTHROPIC_USE_DEFAULT_CREDENTIALS=1` after `ant auth login`) | <https://platform.claude.com/> |
| AI (OpenAI) | `OPENAI_API_KEY`, optional `OPENAI_MODEL` | <https://platform.openai.com/> |
| AI (Groq, free tier, no card) | `GROQ_API_KEY`, optional `GROQ_MODEL` (default `openai/gpt-oss-120b`), `GROQ_TPM_LIMIT` (default 8000) | <https://console.groq.com/keys> |
| Web search | `TAVILY_API_KEY` or `BRAVE_SEARCH_API_KEY`, or `SEARCH_PROVIDER=anthropic_web_search` | tavily.com, brave.com/search/api |
| Job discovery | `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` | <https://developer.adzuna.com/> |
| Google Calendar / Gmail | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (redirect URI `http://127.0.0.1:3000/api/integrations/google/callback`) | Google Cloud Console → APIs & Services → Credentials |
| Email reminders | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | your email provider |

Restart the app after editing `.env.local`.

### What works without any keys
Career profile (manual entry, PDF/DOCX/TXT import of text), job entry and manual requirement editing,
deterministic keyword coverage, resume editing with validation and PDF/DOCX/TXT export, locale rules,
tracker, interviews and `.ics` calendar files, offers and comparisons (with dated ECB exchange rates,
or a manual rate when offline), analytics, document vault, mock-interview notes and data export.
Screens that need AI or search say so and offer the manual path.

## 4. Cost

CareerOS is free. Providers bill you directly:

- Each AI task (extract a JD, match, draft a resume, review, research summary…) is one or a few model calls.
  Settings → Usage shows an estimate per task from public list prices; your provider's invoice is the truth.
- A full **Prepare application** run is roughly 6–10 model calls.
- A **daily cost limit** (default $20, Settings → Limits & scoring) stops new AI tasks when reached.
- Web search providers have free tiers; Adzuna's developer tier is free; ECB exchange rates (Frankfurter) are free.

## 5. Where your data lives, backup and restore

Everything is in the data folder (default `./data`, change with `CAREEROS_DATA_DIR`):

```
data/
  careeros.db        SQLite database (all records)
  careeros.db-wal    write-ahead log (part of the database while the app runs)
  files/             uploads, exports, vault documents (per user)
  secret.key         only if APP_SECRET is not set
```

**Back up:** stop the app, then copy the whole folder (and keep `.env.local`, because `APP_SECRET` decrypts saved keys):

```bash
cp -R data "careeros-backup-$(date +%Y%m%d)"
```

**Restore:** stop the app, replace `data/` with the backup copy, start the app.

**Export:** Settings → Privacy & data → *Download JSON export* (all records, without passwords or keys).
**Delete:** Settings → Privacy & data → *Delete my account* removes every record and file.

Data sent to AI/search providers while running tasks follows their own retention policies. CareerOS sends
only what a task needs, never passwords, and never personal identifiers in web searches.

## 6. Tests

```bash
npm run typecheck
```

```bash
npm run lint
```

```bash
npm test
```

```bash
npm run test:e2e
```

```bash
npm run test:live
```

- `npm test` — unit and integration tests (Vitest). Uses a temporary database and deterministic **test fixtures**
  in place of AI/search, so it needs no keys and costs nothing.
- `npm run test:e2e` — Playwright end-to-end flow (builds the app, runs it with fixtures and a throwaway data folder).
  Uses the Chromium Playwright provides (`npx playwright install chromium` if you don't have it).
- `npm run test:live` — real calls to each provider you have keys for (may cost a few cents). Checks without keys are reported as **skipped**.

Fixture output is only possible when `CAREEROS_FIXTURE_AI=1` **and** the app runs under tests (`NODE_ENV=test` or `CAREEROS_E2E=1`),
and the UI then shows a red **TEST MODE** banner. It is never shown as real data.

## 7. Optional: run on a server

CareerOS is built for one person on one computer. If you host it anyway:

1. Put it behind HTTPS (e.g. Caddy or nginx) and set `COOKIE_SECURE=true`.
2. Change the bind address in `package.json` (`-H 127.0.0.1`) only behind that proxy.
3. Keep `data/` on a persistent, backed-up disk; never expose it as static files.
4. Keep `CAREEROS_ALLOW_SIGNUP` unset so nobody else can create an account.
5. Update the Google OAuth redirect URI to your HTTPS address.

## 8. Project layout

```
src/app/(auth)        login and first-run setup
src/app/(app)         the app screens (home, profile, jobs, studio, companies, interviews, growth, tracker, settings)
src/app/api           JSON API (every route checks the signed-in user)
src/lib/db            SQLite schema (Drizzle) — migrations in drizzle/
src/lib/ai            provider adapters (Anthropic, OpenAI), structured output, cost tracking, test fixtures
src/lib/search        safe fetching, HTML-to-text, search providers, source records
src/lib/services      feature logic (profile, jobs, resume, research, interview, tracker, …, orchestrator)
src/lib/scoring       deterministic fit score, keyword coverage, quote location
src/components        UI
tests/                unit, integration (Vitest) and e2e (Playwright)
scripts/              setup, migrate, e2e server, live smoke tests
```

Engineering rules for contributors: [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md).

## 9. Known limitations

See the "Known limitations" section in [`IMPLEMENTATION_STATUS.md`](IMPLEMENTATION_STATUS.md).
