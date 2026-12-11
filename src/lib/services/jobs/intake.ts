import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "../../db";
import { AppError, badRequest, conflict } from "../../errors";
import { canonicalizeUrl, contentHash, newId, nowIso } from "../../util";
import { fetchReadable } from "../../search";
import { audit } from "../../audit";
import { findOrCreateCompany } from "../companies";
import { ensurePrimaryApplication, setJobTaskStatus } from "../jobStatus";
import { markJobChanged } from "../stale";
import { getOwned } from "../ownership";
import { detectDuplicates, guessCountryCode, mapJobPosting, provisionalTitle, splitLocations, type DuplicateCandidate, type DuplicatePool, type JobMetaExt } from "./pure";

export type Job = typeof schema.jobs.$inferSelect;
export type JdVersion = typeof schema.jdVersions.$inferSelect;
export type Requirement = typeof schema.requirements.$inferSelect;
export type AnalysisVersion = typeof schema.analysisVersions.$inferSelect;
export type Match = typeof schema.matches.$inferSelect;

export interface CreateJobInput {
  text?: string | null;
  url?: string | null;
  title?: string | null;
  company?: string | null;
  location?: string | null;
  language?: string | null;
}

const MIN_JD_CHARS = 40;
const PASTE_HINT = "CareerOS never bypasses logins or paywalls — paste the job description text instead.";

const clean = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);

/** Read a public job page (SSRF-safe). Prefers JSON-LD JobPosting fields. Any failure → url_extraction_failed (422). */
export async function fetchJobPage(url: string) {
  let page: Awaited<ReturnType<typeof fetchReadable>>;
  try {
    page = await fetchReadable(url, { maxChars: 60000 });
  } catch (e) {
    const code = e instanceof AppError ? e.code : "fetch_failed";
    const reason =
      code === "blocked_url" || code === "invalid_url"
        ? "This URL cannot be fetched (it is invalid, local or points to a private network address)."
        : code === "fetch_blocked"
          ? "The page requires sign-in or blocks automated access."
          : code === "fetch_not_found"
            ? "The page was not found (the posting may have expired)."
            : code === "fetch_unsupported"
              ? "This file type cannot be imported from a URL."
              : `The page could not be read${e instanceof Error && e.message ? ` (${e.message.replace(/\s*Paste the text instead\.?/i, "")})` : ""}.`;
    throw new AppError("url_extraction_failed", `${reason} ${PASTE_HINT}`, 422, { cause: code });
  }
  if (page.loginWall) throw new AppError("url_extraction_failed", `The page appears to be behind a sign-in wall. ${PASTE_HINT}`, 422, { cause: "login_wall" });
  const jp = mapJobPosting(page.jobPosting);
  const text = jp?.description && jp.description.length >= 200 ? jp.description : page.text;
  if (!text || text.trim().length < 200) throw new AppError("url_extraction_failed", `Too little readable job text was found on that page. ${PASTE_HINT}`, 422, { cause: "too_short" });
  return { text: text.trim(), finalUrl: page.finalUrl, pageTitle: page.title, jobPosting: jp };
}

/** All of the user's jobs with their JD content hashes, as a duplicate-detection pool. */
function duplicatePool(userId: string): DuplicatePool[] {
  const db = getDb();
  const jobs = db.select().from(schema.jobs).where(eq(schema.jobs.userId, userId)).all();
  const versions = db.select({ jobId: schema.jdVersions.jobId, hash: schema.jdVersions.contentHash }).from(schema.jdVersions).where(eq(schema.jdVersions.userId, userId)).all();
  const hashes = new Map<string, string[]>();
  for (const v of versions) hashes.set(v.jobId, [...(hashes.get(v.jobId) ?? []), v.hash]);
  return jobs.map((j) => ({
    id: j.id,
    title: j.title,
    companyName: j.companyName,
    locationText: j.locationText,
    canonicalUrl: j.canonicalUrl,
    contentHashes: [...new Set([...(hashes.get(j.id) ?? []), ...(j.contentHash ? [j.contentHash] : [])])],
    status: j.status,
    archivedAt: j.archivedAt,
    duplicateDecision: j.duplicateDecision,
    duplicateOfJobId: j.duplicateOfJobId,
    createdAt: j.createdAt,
  }));
}

/** Likely duplicates of a saved job (never merged automatically). */
export function findJobDuplicates(userId: string, jobId: string): DuplicateCandidate[] {
  const job = getOwned(schema.jobs, jobId, userId, "Job");
  const pool = duplicatePool(userId);
  const self = pool.find((p) => p.id === jobId);
  const subject = { id: job.id, canonicalUrl: job.canonicalUrl, contentHashes: self?.contentHashes ?? [], companyName: job.companyName, title: job.title, locationText: job.locationText };
  // A job the user already marked distinct from a specific job should not keep flagging that job.
  return detectDuplicates(subject, pool).filter((c) => !(job.duplicateDecision === "retained_distinct" && job.duplicateOfJobId === c.jobId));
}

/**
 * FR-05 intake: accept pasted text or a public URL; preserve source, URL, retrieval date and raw JD as an
 * immutable jd_versions v1 with content hash; detect likely duplicates without merging.
 */
export async function createJob(userId: string, input: CreateJobInput): Promise<{ job: Job; jdVersion: JdVersion; duplicates: DuplicateCandidate[] }> {
  const text = clean(input.text);
  const url = clean(input.url);
  if (!text && !url) throw badRequest("Paste the job description text or enter a public job posting URL.");
  if (url && !canonicalizeUrl(url)) throw badRequest("That does not look like a valid URL. Use a full https:// link or paste the text.");
  if (text && text.length < MIN_JD_CHARS) throw badRequest(`The job description is too short (${text.length} characters). Paste the full posting.`);

  let rawText = text ?? "";
  let source: "paste" | "url" = "paste";
  let sourceUrl = url;
  let jp: ReturnType<typeof mapJobPosting> = null;
  if (url && !text) {
    const page = await fetchJobPage(url);
    rawText = page.text;
    source = "url";
    sourceUrl = page.finalUrl || url;
    jp = page.jobPosting;
  }

  const title = clean(input.title) ?? jp?.title ?? provisionalTitle(rawText);
  const companyName = clean(input.company) ?? jp?.company ?? null;
  const company = companyName ? findOrCreateCompany(userId, companyName) : null;
  const locInput = clean(input.location);
  const locations = locInput ? splitLocations(locInput) : (jp?.locations ?? []);
  const locationText = locInput ?? (locations.length ? locations.join(" / ") : null);
  const now = nowIso();
  const hash = contentHash(rawText);
  const metadata: JobMetaExt = {
    userOverrides: { title: !!clean(input.title), company: !!clean(input.company), location: !!locInput, language: !!clean(input.language) },
    countryCodeSuggestion: locations.length === 1 ? guessCountryCode(locations[0]) : null,
    jsonLd: jp ? { title: jp.title, company: jp.company, locations: jp.locations, datePosted: jp.datePosted, validThrough: jp.validThrough, employmentType: jp.employmentType, workModel: jp.workModel, compensation: jp.compensation } : null,
    compensation: jp?.compensation ?? null,
    deadline: jp?.validThrough ?? null,
  };
  const jobId = newId();
  const jdvId = newId();
  const db = getDb();
  db.transaction((tx) => {
    tx.insert(schema.jobs)
      .values({
        id: jobId,
        userId,
        companyId: company?.id ?? null,
        title,
        companyName: company?.name ?? companyName,
        locationText,
        locations,
        locationConfirmed: false,
        countryCode: null,
        workModel: jp?.workModel ?? null,
        language: clean(input.language),
        source,
        sourceUrl,
        canonicalUrl: canonicalizeUrl(sourceUrl),
        contentHash: hash,
        status: "saved",
        statusChangedAt: now,
        currentJdVersionId: jdvId,
        metadata,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    tx.insert(schema.jdVersions).values({ id: jdvId, userId, jobId, version: 1, rawText, sourceUrl, retrievedAt: now, contentHash: hash, language: clean(input.language), createdAt: now }).run();
  });
  ensurePrimaryApplication(userId, jobId);
  audit(userId, "job_created", "job", jobId, { source, hasUrl: !!sourceUrl });
  const duplicates = findJobDuplicates(userId, jobId);
  return { job: getOwned(schema.jobs, jobId, userId, "Job"), jdVersion: getOwned(schema.jdVersions, jdvId, userId, "JD version"), duplicates };
}

/** Add a new immutable JD version (pasted text or public URL). Marks dependent outputs stale; nothing is deleted. */
export async function addJdVersion(userId: string, jobId: string, input: { text?: string | null; url?: string | null }): Promise<JdVersion> {
  const job = getOwned(schema.jobs, jobId, userId, "Job");
  let text = clean(input.text);
  const url = clean(input.url);
  let sourceUrl = url ?? null;
  if (!text && url) {
    const page = await fetchJobPage(url);
    text = page.text;
    sourceUrl = page.finalUrl || url;
  }
  if (!text) throw badRequest("Paste the updated job description text or enter a public URL.");
  if (text.length < MIN_JD_CHARS) throw badRequest(`The job description is too short (${text.length} characters).`);
  const db = getDb();
  const latest = db
    .select()
    .from(schema.jdVersions)
    .where(and(eq(schema.jdVersions.userId, userId), eq(schema.jdVersions.jobId, jobId)))
    .orderBy(desc(schema.jdVersions.version))
    .get();
  const hash = contentHash(text);
  const current = job.currentJdVersionId ? db.select().from(schema.jdVersions).where(eq(schema.jdVersions.id, job.currentJdVersionId)).get() : latest;
  if (current && current.contentHash === hash) throw conflict("This text is identical to the current job description version.");
  const now = nowIso();
  const id = newId();
  db.transaction((tx) => {
    tx.insert(schema.jdVersions)
      .values({ id, userId, jobId, version: (latest?.version ?? 0) + 1, rawText: text!, sourceUrl: sourceUrl ?? job.sourceUrl, retrievedAt: now, contentHash: hash, language: job.language, createdAt: now })
      .run();
    tx.update(schema.jobs).set({ currentJdVersionId: id, contentHash: hash, updatedAt: now }).where(eq(schema.jobs.id, jobId)).run();
  });
  markJobChanged(userId, jobId);
  if (job.analysisStatus !== "not_started") setJobTaskStatus(userId, jobId, "analysisStatus", "stale");
  audit(userId, "jd_version_added", "job", jobId, { version: (latest?.version ?? 0) + 1 });
  return getOwned(schema.jdVersions, id, userId, "JD version");
}

/**
 * Resolve a duplicate candidate. "keep" records the decision; "merge" archives this job (duplicateOfJobId,
 * duplicateDecision "merged") and adds its JD as a new version of the target when the content differs. Nothing is deleted.
 */
export async function resolveDuplicate(userId: string, jobId: string, input: { action: "keep" | "merge"; targetJobId: string }) {
  const job = getOwned(schema.jobs, jobId, userId, "Job");
  const target = getOwned(schema.jobs, input.targetJobId, userId, "Job");
  if (job.id === target.id) throw badRequest("A job cannot be a duplicate of itself.");
  const db = getDb();
  const now = nowIso();
  if (input.action === "keep") {
    db.update(schema.jobs).set({ duplicateDecision: "retained_distinct", duplicateOfJobId: target.id, updatedAt: now }).where(eq(schema.jobs.id, job.id)).run();
    audit(userId, "job_duplicate_retained", "job", job.id, { otherJobId: target.id });
    return { job: getOwned(schema.jobs, job.id, userId, "Job"), targetJobId: target.id, addedJdVersion: null as JdVersion | null };
  }
  if (job.duplicateDecision === "merged") throw conflict("This job was already merged into another job.");
  if (target.duplicateDecision === "merged") throw badRequest("The selected job was itself merged into another job; merge into that one instead.");
  const jdv = job.currentJdVersionId ? db.select().from(schema.jdVersions).where(eq(schema.jdVersions.id, job.currentJdVersionId)).get() : null;
  const targetHashes = db.select({ h: schema.jdVersions.contentHash }).from(schema.jdVersions).where(and(eq(schema.jdVersions.userId, userId), eq(schema.jdVersions.jobId, target.id))).all().map((r) => r.h);
  let added: JdVersion | null = null;
  if (jdv && !targetHashes.includes(jdv.contentHash)) added = await addJdVersion(userId, target.id, { text: jdv.rawText });
  db.update(schema.jobs).set({ archivedAt: job.archivedAt ?? now, duplicateOfJobId: target.id, duplicateDecision: "merged", updatedAt: now }).where(eq(schema.jobs.id, job.id)).run();
  audit(userId, "job_duplicate_merged", "job", job.id, { intoJobId: target.id, addedVersion: added?.version ?? null });
  return { job: getOwned(schema.jobs, job.id, userId, "Job"), targetJobId: target.id, addedJdVersion: added };
}

export function currentJdVersion(userId: string, job: Job): JdVersion {
  const db = getDb();
  const v = job.currentJdVersionId
    ? db.select().from(schema.jdVersions).where(and(eq(schema.jdVersions.id, job.currentJdVersionId), eq(schema.jdVersions.userId, userId))).get()
    : db.select().from(schema.jdVersions).where(and(eq(schema.jdVersions.userId, userId), eq(schema.jdVersions.jobId, job.id))).orderBy(desc(schema.jdVersions.version)).get();
  if (!v) throw badRequest("This job has no job description text yet. Add a JD version first.");
  return v;
}
