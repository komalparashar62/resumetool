import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import { getDb, schema } from "../../db";
import { AppError, notConfigured } from "../../errors";
import { newId, nowIso } from "../../util";
import { audit } from "../../audit";
import { webSearch, safeFetch, extractPage, fetchReadable } from "../../search";
import { getOwned } from "../ownership";
import { getUserSettings } from "../settings";
import { getAdzunaCredentials } from "../integrations/connections";
import { sendDiscoveryAlert } from "../integrations/smtp";
import { adzunaAdapter, fetchBoard } from "../../discover/adapters";
import { applyFilters, canonicalJobUrl, dedupeBatch, dedupDecision, descriptionHash, employerTitleLocationKey, isRestrictedHost, matchesQuery, normalizeSearchHits, detectRemoteType, detectSeniority, detectSponsorship, type ExistingKeys } from "../../discover/normalize";
import { classifyPostingStatus } from "../../discover/posting";
import { computeNextRun, initialNextRun } from "../../discover/schedule";
import type { BoardToken, DiscoveryFilters, NormalizedJob, SourceKind } from "../../discover/types";
import type { ManualAddSchema, SavedSearchCreateSchema, SavedSearchPatchSchema } from "../../discover/schemas";

export type DiscoveredRow = typeof schema.discoveredJobs.$inferSelect;
export type SavedSearchRow = typeof schema.savedSearches.$inferSelect;

export interface SourceError {
  source: string;
  code: string;
  message: string;
}

export interface DiscoveryInput {
  query: string;
  filters: DiscoveryFilters;
  sources: SourceKind[];
  boardTokens: BoardToken[];
}

export interface DiscoveryRunResult {
  results: (DiscoveredRow & { newInThisRun: boolean })[];
  fetched: number;
  matched: number;
  inserted: number;
  refreshed: number;
  duplicates: number;
  errors: SourceError[];
  sourcesSucceeded: string[];
}

function errInfo(source: string, e: unknown): SourceError {
  if (e instanceof AppError) return { source, code: e.code, message: e.message };
  return { source, code: "error", message: (e as Error)?.message ?? String(e) };
}

/** Collect raw results from every selected source; failures are per-source (partial success). */
async function collect(userId: string, input: DiscoveryInput): Promise<{ jobs: NormalizedJob[]; errors: SourceError[]; succeeded: string[] }> {
  const jobs: NormalizedJob[] = [];
  const errors: SourceError[] = [];
  const succeeded: string[] = [];
  const tasks: Promise<void>[] = [];
  for (const kind of input.sources) {
    if (kind === "adzuna") {
      tasks.push(
        (async () => {
          const creds = getAdzunaCredentials(userId);
          if (!creds) throw notConfigured("Adzuna", "Adzuna is not configured: add your App ID and App key in Settings → Integrations (or set ADZUNA_APP_ID / ADZUNA_APP_KEY).");
          const r = await adzunaAdapter(creds).search({ query: input.query, filters: input.filters });
          jobs.push(...r);
          succeeded.push("adzuna");
        })().catch((e) => {
          errors.push(errInfo("adzuna", e));
        }),
      );
    } else if (kind === "web_search") {
      tasks.push(
        (async () => {
          const where = [input.filters.city, input.filters.country?.toUpperCase()].filter(Boolean).join(" ");
          const q = [input.query || (input.filters.titles ?? []).join(" OR "), "job opening", where, input.filters.workModels?.includes("remote") ? "remote" : ""].filter(Boolean).join(" ").trim();
          if (!q || q === "job opening") throw new AppError("bad_request", "Web search needs a query or job title.", 400);
          const r = await webSearch(userId, q, { maxResults: 10 });
          jobs.push(...normalizeSearchHits(r.hits, r.isFixture));
          succeeded.push("web_search");
        })().catch((e) => {
          errors.push(errInfo("web_search", e));
        }),
      );
    } else {
      const tokens = input.boardTokens.filter((t) => t.provider === kind);
      if (!tokens.length) {
        errors.push({ source: kind, code: "bad_request", message: `Add at least one ${kind} board token (the company slug from its job board URL).` });
        continue;
      }
      for (const t of tokens) {
        tasks.push(
          fetchBoard(t.provider, t.token)
            .then((r) => {
              jobs.push(...r.filter((j) => matchesQuery(j, input.query)));
              succeeded.push(`${t.provider}:${t.token}`);
            })
            .catch((e) => {
              errors.push(errInfo(`${t.provider}:${t.token}`, e));
            }),
        );
      }
    }
  }
  await Promise.all(tasks);
  return { jobs, errors, succeeded };
}

function existingKeys(userId: string): { keys: ExistingKeys; byUrl: Map<string, DiscoveredRow> } {
  const rows = getDb().select().from(schema.discoveredJobs).where(eq(schema.discoveredJobs.userId, userId)).all();
  const keys: ExistingKeys = { canonicalUrls: new Set(), etlKeys: new Set(), contentHashes: new Set() };
  const byUrl = new Map<string, DiscoveredRow>();
  for (const r of rows) {
    keys.canonicalUrls.add(r.canonicalUrl);
    byUrl.set(r.canonicalUrl, r);
    const etl = employerTitleLocationKey(r);
    if (etl) keys.etlKeys.add(etl);
    if (r.contentHash) keys.contentHashes.add(r.contentHash);
  }
  return { keys, byUrl };
}

/** Persist normalised results with dedup (canonical URL unique index + employer/title/location + content hash). */
export function persistResults(userId: string, jobs: NormalizedJob[], savedSearchId: string | null): { rows: (DiscoveredRow & { newInThisRun: boolean })[]; inserted: number; refreshed: number; duplicates: number } {
  const db = getDb();
  const now = nowIso();
  const { keys, byUrl } = existingKeys(userId);
  const batch = dedupeBatch(jobs);
  let duplicates = jobs.length - batch.length;
  let inserted = 0;
  let refreshed = 0;
  const ids: { id: string; isNewRow: boolean }[] = [];
  db.transaction(() => {
    for (const j of batch) {
      const canonicalUrl = canonicalJobUrl(j.sourceUrl, j.description ?? j.snippet);
      const decision = dedupDecision(j, keys);
      if (decision.kind === "duplicate") {
        duplicates++;
        continue;
      }
      if (decision.kind === "same_url") {
        const ex = byUrl.get(canonicalUrl)!;
        const patch: Partial<typeof schema.discoveredJobs.$inferInsert> = {};
        // A live employer board listing confirms the posting is present right now; snippets/aggregators never downgrade a status.
        if (j.postingStatus === "active") {
          patch.postingStatus = "active";
          patch.lastCheckedAt = now;
        }
        if (!ex.savedSearchId && savedSearchId) patch.savedSearchId = savedSearchId;
        if (!ex.description && j.description) {
          patch.description = j.description;
          patch.contentHash = descriptionHash(j.description);
        }
        if (Object.keys(patch).length) db.update(schema.discoveredJobs).set(patch).where(eq(schema.discoveredJobs.id, ex.id)).run();
        refreshed++;
        ids.push({ id: ex.id, isNewRow: false });
        continue;
      }
      const id = newId();
      const res = db
        .insert(schema.discoveredJobs)
        .values({
          id,
          userId,
          savedSearchId,
          source: j.source,
          sourceUrl: j.sourceUrl,
          canonicalUrl,
          title: j.title.slice(0, 300),
          company: j.company,
          location: j.location,
          remoteType: j.remoteType,
          seniority: j.seniority,
          postedAt: j.postedAt,
          discoveredAt: now,
          lastCheckedAt: j.postingStatus === "active" ? now : null,
          postingStatus: j.postingStatus,
          salaryMin: j.salaryMin,
          salaryMax: j.salaryMax,
          currency: j.currency,
          sponsorship: j.sponsorship,
          snippet: j.snippet,
          description: j.description ? j.description.slice(0, 100_000) : null,
          contentHash: descriptionHash(j.description),
          isNew: true,
          isFixture: !!j.isFixture,
          createdAt: now,
        })
        .onConflictDoNothing()
        .run();
      if (res.changes === 0) {
        duplicates++;
        continue;
      }
      inserted++;
      ids.push({ id, isNewRow: true });
      keys.canonicalUrls.add(canonicalUrl);
      const etl = employerTitleLocationKey(j);
      if (etl) keys.etlKeys.add(etl);
      const ch = descriptionHash(j.description);
      if (ch) keys.contentHashes.add(ch);
    }
  });
  const rows = ids.length ? db.select().from(schema.discoveredJobs).where(and(eq(schema.discoveredJobs.userId, userId), inArray(schema.discoveredJobs.id, ids.map((i) => i.id)))).all() : [];
  const newSet = new Set(ids.filter((i) => i.isNewRow).map((i) => i.id));
  return { rows: rows.map((r) => ({ ...r, newInThisRun: newSet.has(r.id) })), inserted, refreshed, duplicates };
}

/** Run a discovery search across sources, filter, dedup and persist. */
export async function runDiscovery(userId: string, input: DiscoveryInput, savedSearchId: string | null = null): Promise<DiscoveryRunResult> {
  const { jobs, errors, succeeded } = await collect(userId, input);
  const filtered = applyFilters(jobs, input.filters);
  const p = persistResults(userId, filtered, savedSearchId);
  return { results: p.rows, fetched: jobs.length, matched: filtered.length, inserted: p.inserted, refreshed: p.refreshed, duplicates: p.duplicates, errors, sourcesSucceeded: succeeded };
}

export function listDiscovered(userId: string, opts: { savedSearchId?: string | null; status?: string | null; includeDismissed?: boolean; onlyNew?: boolean; limit?: number } = {}) {
  const conds = [eq(schema.discoveredJobs.userId, userId)];
  if (opts.savedSearchId) conds.push(eq(schema.discoveredJobs.savedSearchId, opts.savedSearchId));
  if (opts.status) conds.push(eq(schema.discoveredJobs.postingStatus, opts.status));
  if (!opts.includeDismissed) conds.push(eq(schema.discoveredJobs.dismissed, false));
  if (opts.onlyNew) conds.push(eq(schema.discoveredJobs.isNew, true));
  return getDb()
    .select()
    .from(schema.discoveredJobs)
    .where(and(...conds))
    .orderBy(desc(schema.discoveredJobs.discoveredAt))
    .limit(opts.limit ?? 500)
    .all();
}

export function markViewed(userId: string, ids: string[]) {
  if (!ids.length) return 0;
  return getDb()
    .update(schema.discoveredJobs)
    .set({ isNew: false })
    .where(and(eq(schema.discoveredJobs.userId, userId), inArray(schema.discoveredJobs.id, ids)))
    .run().changes;
}

export function patchDiscovered(userId: string, id: string, patch: { savedJobId?: string | null; dismissed?: boolean; isNew?: boolean }) {
  getOwned(schema.discoveredJobs, id, userId, "Discovered job");
  const set: Partial<typeof schema.discoveredJobs.$inferInsert> = {};
  if (patch.savedJobId !== undefined) {
    if (patch.savedJobId) getOwned(schema.jobs, patch.savedJobId, userId, "Job");
    set.savedJobId = patch.savedJobId;
    set.isNew = false;
  }
  if (patch.dismissed !== undefined) set.dismissed = patch.dismissed;
  if (patch.isNew !== undefined) set.isNew = patch.isNew;
  if (Object.keys(set).length) getDb().update(schema.discoveredJobs).set(set).where(eq(schema.discoveredJobs.id, id)).run();
  if (patch.savedJobId) audit(userId, "discover.saved_to_jobs", "discovered_job", id, { jobId: patch.savedJobId });
  return getOwned(schema.discoveredJobs, id, userId, "Discovered job");
}

export function deleteDiscovered(userId: string, id: string) {
  getOwned(schema.discoveredJobs, id, userId, "Discovered job");
  getDb().delete(schema.discoveredJobs).where(eq(schema.discoveredJobs.id, id)).run();
}

/** "Check posting": safe fetch of the original link → active / expired / inaccessible / unknown. Never fetches restricted platforms. */
export async function checkPosting(userId: string, id: string) {
  const row = getOwned(schema.discoveredJobs, id, userId, "Discovered job");
  if (!row.sourceUrl) throw new AppError("bad_request", "This entry has no link to check.", 400);
  let result: { status: DiscoveredRow["postingStatus"]; reason: string };
  if (row.isFixture) {
    result = { status: row.postingStatus, reason: "Test fixture result — not checked against a live site." };
  } else if (isRestrictedHost(row.sourceUrl)) {
    result = { status: "inaccessible", reason: "This platform restricts automated access, so CareerOS does not fetch it. Open the link in your browser." };
  } else {
    try {
      const r = await safeFetch(row.sourceUrl, { timeoutMs: 15000 });
      const isHtml = r.contentType.toLowerCase().includes("html") || r.text.trimStart().startsWith("<");
      const page = isHtml && r.status < 400 ? extractPage(r.text) : null;
      result = classifyPostingStatus({
        httpStatus: r.status,
        text: page?.text ?? (r.status < 400 ? r.text.slice(0, 20000) : null),
        finalUrl: r.finalUrl,
        loginWall: page?.loginWall ?? false,
        validThrough: (page?.jobPosting?.validThrough as string | undefined) ?? null,
        hasJobPosting: !!page?.jobPosting,
        fromSearchSnippet: row.source === "web_search",
      });
    } catch (e) {
      result = classifyPostingStatus({ error: e instanceof AppError ? e.message : "network error" });
    }
  }
  const now = nowIso();
  getDb().update(schema.discoveredJobs).set({ postingStatus: result.status, lastCheckedAt: now }).where(eq(schema.discoveredJobs.id, id)).run();
  return { job: getOwned(schema.discoveredJobs, id, userId, "Discovered job"), check: result };
}

/** Manually add a link or pasted description. If only a link is given we try a safe fetch for the title/description. */
export async function addManual(userId: string, input: z.infer<typeof ManualAddSchema>) {
  let title = input.title?.trim() || null;
  let text = input.text?.trim() || null;
  const warnings: string[] = [];
  if (input.url && (!title || !text) && !isRestrictedHost(input.url)) {
    try {
      const page = await fetchReadable(input.url, { maxChars: 60000 });
      if (!page.loginWall) {
        title = title ?? ((page.jobPosting?.title as string | undefined) || page.title || null);
        text = text ?? page.text;
      } else warnings.push("The page shows a sign-in wall; paste the description to keep a copy.");
    } catch (e) {
      warnings.push(e instanceof AppError ? e.message : "Could not fetch the link; paste the description to keep a copy.");
    }
  } else if (input.url && isRestrictedHost(input.url)) {
    warnings.push("This platform restricts automated access, so CareerOS stored the link without fetching it. Paste the description to keep a copy.");
  }
  if (!title) {
    const firstLine = text?.split("\n").find((l) => l.trim().length > 3)?.trim();
    title = firstLine ? firstLine.slice(0, 200) : null;
  }
  if (!title) throw new AppError("bad_request", "Add a job title (CareerOS could not determine one).", 400);
  const job: NormalizedJob = {
    source: "manual",
    sourceUrl: input.url ?? "",
    title,
    company: input.company?.trim() || null,
    location: input.location?.trim() || null,
    remoteType: detectRemoteType(input.location, title, text),
    seniority: detectSeniority(title),
    postedAt: null,
    salaryMin: null,
    salaryMax: null,
    currency: null,
    sponsorship: detectSponsorship(text),
    snippet: text ? text.replace(/\s+/g, " ").slice(0, 280) : null,
    description: text,
    postingStatus: "unknown",
  };
  const { keys, byUrl } = existingKeys(userId);
  const d = dedupDecision(job, keys);
  if (d.kind === "same_url") return { job: byUrl.get(canonicalJobUrl(job.sourceUrl, job.description))!, duplicate: true, warnings };
  if (d.kind === "duplicate") {
    const etl = employerTitleLocationKey(job);
    const ch = descriptionHash(job.description);
    const existing = [...byUrl.values()].find((r) => (etl && employerTitleLocationKey(r) === etl) || (ch && r.contentHash === ch));
    if (existing) return { job: existing, duplicate: true, warnings };
  }
  const p = persistResults(userId, [job], null);
  if (!p.rows[0]) throw new AppError("conflict", "This job is already in your discovered list.", 409);
  return { job: p.rows[0], duplicate: false, warnings };
}

// ── Saved searches ───────────────────────────────────────────────────────

type CreateInput = z.infer<typeof SavedSearchCreateSchema>;
type PatchInput = z.infer<typeof SavedSearchPatchSchema>;

export function listSavedSearches(userId: string) {
  const db = getDb();
  const searches = db.select().from(schema.savedSearches).where(eq(schema.savedSearches.userId, userId)).orderBy(desc(schema.savedSearches.createdAt)).all();
  const counts = new Map<string, { total: number; isNew: number }>();
  for (const r of db.select({ s: schema.discoveredJobs.savedSearchId, isNew: schema.discoveredJobs.isNew, dismissed: schema.discoveredJobs.dismissed }).from(schema.discoveredJobs).where(eq(schema.discoveredJobs.userId, userId)).all()) {
    if (!r.s || r.dismissed) continue;
    const c = counts.get(r.s) ?? { total: 0, isNew: 0 };
    c.total++;
    if (r.isNew) c.isNew++;
    counts.set(r.s, c);
  }
  const lastRuns = db.select().from(schema.scheduledRuns).where(and(eq(schema.scheduledRuns.userId, userId), eq(schema.scheduledRuns.kind, "saved_search"))).orderBy(desc(schema.scheduledRuns.startedAt)).limit(200).all();
  return searches.map((s) => ({
    ...s,
    counts: counts.get(s.id) ?? { total: 0, isNew: 0 },
    lastRun: lastRuns.find((r) => r.refId === s.id) ?? null,
  }));
}

export function createSavedSearch(userId: string, input: CreateInput) {
  const now = nowIso();
  const id = newId();
  const nextRunAt = input.schedulerEnabled ? initialNextRun(input.cadence, null, new Date()) : null;
  getDb()
    .insert(schema.savedSearches)
    .values({ id, userId, name: input.name, query: input.query, filters: input.filters as Record<string, unknown>, sourceKinds: input.sources, boardTokens: input.boardTokens, cadence: input.cadence, schedulerEnabled: input.schedulerEnabled, emailAlerts: input.emailAlerts, nextRunAt, createdAt: now, updatedAt: now })
    .run();
  audit(userId, "saved_search.create", "saved_search", id, { cadence: input.cadence, schedulerEnabled: input.schedulerEnabled, emailAlerts: input.emailAlerts });
  return getOwned(schema.savedSearches, id, userId, "Saved search");
}

export function updateSavedSearch(userId: string, id: string, patch: PatchInput) {
  const cur = getOwned(schema.savedSearches, id, userId, "Saved search");
  const set: Partial<typeof schema.savedSearches.$inferInsert> = { updatedAt: nowIso() };
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.query !== undefined) set.query = patch.query;
  if (patch.filters !== undefined) set.filters = patch.filters as Record<string, unknown>;
  if (patch.sources !== undefined) set.sourceKinds = patch.sources;
  if (patch.boardTokens !== undefined) set.boardTokens = patch.boardTokens;
  if (patch.cadence !== undefined) set.cadence = patch.cadence;
  if (patch.schedulerEnabled !== undefined) set.schedulerEnabled = patch.schedulerEnabled;
  if (patch.emailAlerts !== undefined) set.emailAlerts = patch.emailAlerts;
  const cadence = set.cadence ?? cur.cadence;
  const enabled = set.schedulerEnabled ?? cur.schedulerEnabled;
  if (patch.cadence !== undefined || patch.schedulerEnabled !== undefined) set.nextRunAt = enabled ? initialNextRun(cadence, cur.lastRunAt, new Date()) : null;
  getDb().update(schema.savedSearches).set(set).where(eq(schema.savedSearches.id, id)).run();
  return getOwned(schema.savedSearches, id, userId, "Saved search");
}

export function deleteSavedSearch(userId: string, id: string) {
  getOwned(schema.savedSearches, id, userId, "Saved search");
  getDb().delete(schema.savedSearches).where(eq(schema.savedSearches.id, id)).run();
  audit(userId, "saved_search.delete", "saved_search", id);
}

export function savedSearchInput(s: SavedSearchRow): DiscoveryInput {
  return { query: s.query, filters: (s.filters ?? {}) as DiscoveryFilters, sources: (s.sourceKinds ?? []) as SourceKind[], boardTokens: (s.boardTokens ?? []) as BoardToken[] };
}

/**
 * Run a saved search (manually or from the scheduler). Records a scheduled_runs row, updates last/next run and errors,
 * and sends an email alert only with explicit opt-in and configured SMTP.
 */
export async function runSavedSearch(userId: string, id: string, opts: { trigger: "manual" | "scheduler"; now?: Date } = { trigger: "manual" }) {
  const s = getOwned(schema.savedSearches, id, userId, "Saved search");
  const db = getDb();
  const now = opts.now ?? new Date();
  const runId = newId();
  db.insert(schema.scheduledRuns).values({ id: runId, userId, kind: "saved_search", refId: id, status: "running", startedAt: now.toISOString(), result: { trigger: opts.trigger } }).run();
  let result: DiscoveryRunResult | null = null;
  let status = "succeeded";
  let error: string | null = null;
  let alert: { sent: boolean; reason: string | null; error?: string } = { sent: false, reason: null };
  try {
    const input = savedSearchInput(s);
    if (!input.sources.length) throw new AppError("bad_request", "This saved search has no sources selected.", 400);
    result = await runDiscovery(userId, input, id);
    if (result.errors.length) {
      status = result.sourcesSucceeded.length ? "partial" : "failed";
      error = result.errors.map((e) => `${e.source}: ${e.message}`).join(" | ").slice(0, 1000);
    }
    const newRows = result.results.filter((r) => r.newInThisRun);
    try {
      alert = await sendDiscoveryAlert(userId, s, newRows);
    } catch (e) {
      alert = { sent: false, reason: null, error: e instanceof AppError ? e.message : String(e) };
    }
  } catch (e) {
    status = "failed";
    error = (e instanceof AppError ? e.message : (e as Error)?.message ?? String(e)).slice(0, 1000);
  }
  const finished = nowIso();
  const nextRunAt = s.schedulerEnabled ? computeNextRun(s.cadence, now) : null;
  db.update(schema.savedSearches).set({ lastRunAt: now.toISOString(), nextRunAt, lastError: error, updatedAt: finished }).where(eq(schema.savedSearches.id, id)).run();
  const summary = result ? { trigger: opts.trigger, fetched: result.fetched, matched: result.matched, inserted: result.inserted, refreshed: result.refreshed, duplicates: result.duplicates, errors: result.errors, alert } : { trigger: opts.trigger, alert };
  db.update(schema.scheduledRuns).set({ status, finishedAt: finished, error, result: summary }).where(eq(schema.scheduledRuns.id, runId)).run();
  return { status, error, result, alert, search: getOwned(schema.savedSearches, id, userId, "Saved search") };
}

/** Saved searches whose scheduler is on (used by the scheduler; does not check due-ness). */
export function scheduledSearches() {
  return getDb().select().from(schema.savedSearches).where(eq(schema.savedSearches.schedulerEnabled, true)).all();
}

export function schedulerOptedIn(userId: string): boolean {
  return getUserSettings(userId).schedulerOptIn === true;
}

