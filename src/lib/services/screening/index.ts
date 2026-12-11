import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "../../db";
import { newId, nowIso, uniq } from "../../util";
import { badRequest } from "../../errors";
import { audit } from "../../audit";
import { runStructured } from "../../ai/run";
import { system, untrusted } from "../../ai/prompts";
import { IdMap, loadApprovedContext, formatContextForPrompt } from "../context";
import { getOwned } from "../ownership";
import { getPreferences } from "../settings";
import { experienceMonths } from "../../profile/rules";
import { findPlaceholders, guardUnsupportedFacts, stripUnseenContactDetails } from "../../outreach/checks";

export const PROMPT_VERSION = "screening_answer@1";

export interface AnswerInput {
  question: string;
  answer: string;
  tags?: string[];
  evidenceIds?: string[];
  jobId?: string | null;
  isTemplate?: boolean;
}

function approvedEvidenceIds(userId: string, ids: string[]): string[] {
  if (!ids.length) return [];
  const approved = new Set(loadApprovedContext(userId).evidence.map((e) => e.id));
  const bad = ids.filter((id) => !approved.has(id));
  if (bad.length) throw badRequest("Only approved evidence can be linked", { unknown: bad });
  return uniq(ids);
}

const normTags = (t: string[] | undefined) => uniq((t ?? []).map((x) => x.trim()).filter(Boolean)).slice(0, 30);

export function listAnswers(userId: string, opts: { jobId?: string | null; tag?: string | null; q?: string | null } = {}) {
  const db = getDb();
  let rows = db.select().from(schema.screeningAnswers).where(eq(schema.screeningAnswers.userId, userId)).orderBy(desc(schema.screeningAnswers.updatedAt)).all();
  if (opts.jobId) rows = rows.filter((r) => r.jobId === opts.jobId || r.jobId === null);
  if (opts.tag) rows = rows.filter((r) => r.tags.some((t) => t.toLowerCase() === opts.tag!.toLowerCase()));
  if (opts.q) {
    const q = opts.q.toLowerCase();
    rows = rows.filter((r) => r.question.toLowerCase().includes(q) || r.answer.toLowerCase().includes(q));
  }
  const jobs = new Map(db.select({ id: schema.jobs.id, title: schema.jobs.title, companyName: schema.jobs.companyName }).from(schema.jobs).where(eq(schema.jobs.userId, userId)).all().map((j) => [j.id, j]));
  return rows.map((r) => ({ ...r, job: r.jobId ? (jobs.get(r.jobId) ?? null) : null, placeholders: findPlaceholders(r.answer) }));
}

export function getAnswer(userId: string, id: string) {
  return getOwned(schema.screeningAnswers, id, userId, "Screening answer");
}

export function createAnswer(userId: string, input: AnswerInput) {
  if (input.jobId) getOwned(schema.jobs, input.jobId, userId, "Job");
  const now = nowIso();
  const id = newId();
  getDb()
    .insert(schema.screeningAnswers)
    .values({ id, userId, question: input.question.trim(), answer: input.answer, tags: normTags(input.tags), evidenceIds: approvedEvidenceIds(userId, input.evidenceIds ?? []), jobId: input.jobId ?? null, isTemplate: input.isTemplate ?? !input.jobId, createdAt: now, updatedAt: now })
    .run();
  audit(userId, "screening.create", "screening_answer", id, {});
  return getAnswer(userId, id);
}

export function updateAnswer(userId: string, id: string, input: Partial<AnswerInput>) {
  const a = getAnswer(userId, id);
  if (input.jobId) getOwned(schema.jobs, input.jobId, userId, "Job");
  const patch: Partial<typeof schema.screeningAnswers.$inferInsert> = { updatedAt: nowIso() };
  if (input.question !== undefined) patch.question = input.question.trim();
  if (input.answer !== undefined) patch.answer = input.answer;
  if (input.tags !== undefined) patch.tags = normTags(input.tags);
  if (input.evidenceIds !== undefined) patch.evidenceIds = approvedEvidenceIds(userId, input.evidenceIds);
  if (input.jobId !== undefined) patch.jobId = input.jobId;
  if (input.isTemplate !== undefined) patch.isTemplate = input.isTemplate;
  getDb().update(schema.screeningAnswers).set(patch).where(eq(schema.screeningAnswers.id, a.id)).run();
  return getAnswer(userId, a.id);
}

export function deleteAnswer(userId: string, id: string) {
  const a = getAnswer(userId, id);
  getDb().delete(schema.screeningAnswers).where(and(eq(schema.screeningAnswers.id, a.id), eq(schema.screeningAnswers.userId, userId))).run();
  audit(userId, "screening.delete", "screening_answer", a.id, {});
  return { ok: true };
}

const Out = z.object({ answer: z.string(), evidence: z.array(z.string()), missing_facts: z.array(z.string()) });

/** Draft an answer from approved evidence. Missing facts become explicit "[add …]" prompts. Not saved until the user saves it. */
export async function draftAnswer(userId: string, input: { question: string; jobId?: string | null; maxChars?: number | null }) {
  const ctx = loadApprovedContext(userId);
  const ids = new IdMap();
  const facts = formatContextForPrompt(ctx, ids);
  const job = input.jobId ? getOwned(schema.jobs, input.jobId, userId, "Job") : null;
  const evidenceAliases = ctx.evidence.map((e) => ids.alias(e.id, "EV"));
  const prompt = [facts, job ? `JOB: ${job.title}${job.companyName ? ` at ${job.companyName}` : ""}` : "", input.maxChars ? `MAX LENGTH: ${input.maxChars} characters` : "", untrusted("screening_question", input.question)].filter(Boolean).join("\n\n");
  const r = await runStructured(
    userId,
    {
      workflow: "screening_answer",
      schemaName: "screening_answer",
      system: system(
        "Draft a truthful answer to the application screening question using only the approved facts (cite EV aliases). Never state salary, work authorisation / visa status, notice period, availability, contact details or anything not in the facts: insert a clear placeholder like '[add salary expectation]' or '[add years of experience with X]' and list each under missing_facts.",
      ),
      prompt,
      schema: Out,
      fixtureInput: { question: input.question, evidenceAliases, company: job?.companyName ?? null, title: job?.title ?? null },
    },
    { promptVersion: PROMPT_VERSION, jobId: job?.id ?? null, validate: (d: z.infer<typeof Out>) => ids.unknown(d.evidence, "EV").map((a) => `unknown evidence id ${a}`) },
  );
  const warnings: string[] = [];
  const c = stripUnseenContactDetails(r.data.answer, prompt);
  if (c.removed.length) warnings.push(`Removed contact details/links not in your inputs (${c.removed.map((d) => d.value).join(", ")})`);
  const g = guardUnsupportedFacts(c.text);
  if (g.replaced.length) warnings.push("Replaced unsupported salary/work-authorisation/notice statements with placeholders");
  const missing = uniq([...r.data.missing_facts, ...g.missing, ...findPlaceholders(g.text)]);
  return { answer: g.text, evidenceIds: uniq(ids.resolveAll(r.data.evidence)), missingFacts: missing, warnings, model: r.model, isFixture: r.isFixture };
}

export interface FieldValue {
  key: string;
  label: string;
  value: string | null;
  note?: string | null;
}

/** Copyable application-form values from the profile and preferences. Unknown values are null ("Not set"). */
export function fieldValues(userId: string): FieldValue[] {
  const db = getDb();
  const profile = db.select().from(schema.profiles).where(eq(schema.profiles.userId, userId)).get();
  const prefs = getPreferences(userId);
  const links = profile?.links ?? [];
  const linkedin = links.find((l) => /linkedin\.com/i.test(l.url) || /linkedin/i.test(l.label));
  const portfolio = links.find((l) => l !== linkedin && /portfolio|website|site|personal/i.test(l.label)) ?? links.find((l) => l !== linkedin);
  const others = links.filter((l) => l !== linkedin && l !== portfolio);
  const exps = db.select().from(schema.experiences).where(and(eq(schema.experiences.userId, userId), eq(schema.experiences.status, "approved"))).all();
  const months = exps.length ? experienceMonths(exps) : null;
  const yearsValue = months && months.months > 0 ? `${months.years} years` : null;
  const workAuth = prefs.workAuthorisation?.filter((w) => w.country?.trim() || w.status?.trim()) ?? [];
  const salary = prefs.compensationMin != null ? `${prefs.compensationCurrency ? prefs.compensationCurrency + " " : ""}${prefs.compensationMin.toLocaleString("en-US")}` : null;
  const cityCountry = [profile?.city, profile?.country].filter((x) => x?.trim()).join(", ") || null;
  const out: FieldValue[] = [
    { key: "full_name", label: "Full name", value: profile?.fullName?.trim() || null },
    { key: "email", label: "Email", value: profile?.email?.trim() || null },
    { key: "phone", label: "Phone", value: profile?.phone?.trim() || null },
    { key: "linkedin", label: "LinkedIn URL", value: linkedin?.url ?? null },
    { key: "portfolio", label: portfolio ? `Portfolio / website (${portfolio.label})` : "Portfolio / website", value: portfolio?.url ?? null },
    ...others.map((l, i) => ({ key: `link_${i + 1}`, label: `Link: ${l.label}`, value: l.url })),
    { key: "city", label: "City", value: profile?.city?.trim() || null },
    { key: "country", label: "Country", value: profile?.country?.trim() || null },
    { key: "city_country", label: "City, country", value: cityCountry },
    {
      key: "work_authorisation",
      label: "Work authorisation (self-reported)",
      value: workAuth.length ? workAuth.map((w) => `${w.country || "Country not set"}: ${w.status || "status not set"}`).join("; ") : null,
      note: "As you entered it in preferences — not verified.",
    },
    { key: "notice_period", label: "Notice period", value: prefs.noticePeriod?.trim() || null },
    { key: "salary_expectation", label: "Salary expectation (minimum)", value: salary, note: prefs.compensationNotes?.trim() || null },
    {
      key: "total_experience",
      label: "Total years of experience",
      value: yearsValue,
      note: months ? `${months.months} months across approved experience (overlaps merged)${months.excluded ? `; ${months.excluded} role(s) excluded because dates are incomplete` : ""}.` : "No approved experience yet.",
    },
  ];
  return out;
}

