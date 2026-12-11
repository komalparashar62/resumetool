import "server-only";
import { and, desc, eq, or } from "drizzle-orm";
import { getDb, schema } from "../../db";
import { newId, nowIso, uniq } from "../../util";
import { badRequest, conflict } from "../../errors";
import { audit } from "../../audit";
import { runStructured } from "../../ai/run";
import { system, untrusted } from "../../ai/prompts";
import { z } from "zod";
import { IdMap, loadApprovedContext, formatContextForPrompt } from "../context";
import { getOwned, findOwned } from "../ownership";
import { ensurePrimaryApplication } from "../jobStatus";
import { loadJobForPrompt } from "./jobContext";
import {
  OUTREACH_TYPE_LABEL,
  checkDraft,
  findPlaceholders,
  guardUnsupportedFacts,
  mentionsCompanyAndRole,
  checkCharLimit,
  stripUnseenContactDetails,
  type OutreachType,
  type ContactDetail,
} from "../../outreach/checks";
import { contactSearchLinks } from "../../outreach/links";
import { outreachFilename, outreachToMarkdown, outreachToText } from "../../outreach/export";

export const PROMPT_VERSION = "outreach_draft@1";
type Draft = typeof schema.outreachDrafts.$inferSelect;

const TYPE_GUIDANCE: Record<OutreachType, string> = {
  cover_letter: "A cover letter of 250–400 words: why this role and company, 2–3 relevant approved achievements, close with a call to action.",
  connection: "A short LinkedIn connection note. Respect the character limit strictly.",
  referral: "A polite referral request to someone at the company: context, why the role fits, a specific low-effort ask.",
  recruiter_email: "A concise email to a recruiter: subject line on the first line as 'Subject: …', role of interest, 2 relevant approved achievements, availability placeholder.",
  follow_up: "A brief follow-up after applying or interviewing: reference the role, restate fit in one sentence, polite next-step question.",
  screening: "Answers to typical screening questions for this role (motivation, relevant experience, salary expectation, work authorisation, notice period). Use placeholders for anything not in the facts.",
  strategy: "An application strategy note for the user: positioning, which approved achievements to lead with, gaps to address honestly, suggested channels. Written to the user, not to the employer.",
};

export interface GenerateInput {
  jobId: string;
  type: OutreachType;
  tone?: string | null;
  charLimit?: number | null;
  recipient?: { name?: string | null; role?: string | null } | null;
  contactId?: string | null;
  userDraft?: string | null;
  evidenceIds?: string[] | null;
  variantCount?: number | null;
}

const OutSchema = z.object({
  variants: z.array(z.object({ label: z.string(), content: z.string(), evidence: z.array(z.string()) })),
  missing_info: z.array(z.object({ field: z.string(), placeholder: z.string() })),
  warnings: z.array(z.string()),
});

/** Draft family root id (revisions share parentId = root id). */
export function rootIdOf(d: Draft): string {
  return d.parentId ?? d.id;
}

export function listDrafts(userId: string, opts: { jobId?: string | null } = {}) {
  const db = getDb();
  const where = opts.jobId ? and(eq(schema.outreachDrafts.userId, userId), eq(schema.outreachDrafts.jobId, opts.jobId)) : eq(schema.outreachDrafts.userId, userId);
  const rows = db.select().from(schema.outreachDrafts).where(where).orderBy(desc(schema.outreachDrafts.createdAt)).all();
  const jobs = new Map(
    db
      .select({ id: schema.jobs.id, title: schema.jobs.title, companyName: schema.jobs.companyName })
      .from(schema.jobs)
      .where(eq(schema.jobs.userId, userId))
      .all()
      .map((j) => [j.id, j]),
  );
  // Group into families; show the latest version of each with a revision count.
  const families = new Map<string, Draft[]>();
  for (const r of rows) {
    const k = rootIdOf(r);
    families.set(k, [...(families.get(k) ?? []), r]);
  }
  return [...families.entries()].map(([rootId, list]) => {
    const latest = list.reduce((a, b) => (b.version > a.version ? b : a));
    const sent = list.find((d) => d.status === "sent");
    return { rootId, latest, versions: list.length, sentAt: sent?.sentAt ?? null, sentChannel: sent?.sentChannel ?? null, job: latest.jobId ? (jobs.get(latest.jobId) ?? null) : null };
  });
}

function familyOf(userId: string, d: Draft): Draft[] {
  const root = rootIdOf(d);
  return getDb()
    .select()
    .from(schema.outreachDrafts)
    .where(and(eq(schema.outreachDrafts.userId, userId), or(eq(schema.outreachDrafts.id, root), eq(schema.outreachDrafts.parentId, root))))
    .orderBy(desc(schema.outreachDrafts.version))
    .all();
}

export function getDraftDetail(userId: string, id: string) {
  const draft = getOwned(schema.outreachDrafts, id, userId, "Draft");
  const job = draft.jobId ? findOwned(schema.jobs, draft.jobId, userId) : null;
  const history = familyOf(userId, draft);
  const evidence = draft.evidenceIds.length
    ? getDb()
        .select({ id: schema.evidence.id, claim: schema.evidence.claim, status: schema.evidence.status })
        .from(schema.evidence)
        .where(eq(schema.evidence.userId, userId))
        .all()
        .filter((e) => draft.evidenceIds.includes(e.id) || draft.variants.some((v) => v.evidenceIds.includes(e.id)))
    : [];
  const events = draft.jobId
    ? getDb()
        .select()
        .from(schema.applicationEvents)
        .where(and(eq(schema.applicationEvents.userId, userId), eq(schema.applicationEvents.jobId, draft.jobId), eq(schema.applicationEvents.type, "outreach_sent")))
        .orderBy(desc(schema.applicationEvents.occurredAt))
        .all()
        .filter((e) => history.some((h) => h.id === (e.payload as any)?.draftId))
    : [];
  return {
    draft,
    job: job ? { id: job.id, title: job.title, companyName: job.companyName } : null,
    history,
    evidence,
    events,
    checks: checkDraft(draft.content, { company: job?.companyName, title: job?.title, charLimit: draft.charLimit }),
    variantChecks: draft.variants.map((v) => ({ id: v.id, ...checkDraft(v.content, { company: job?.companyName, title: job?.title, charLimit: draft.charLimit }) })),
  };
}

/** Approved evidence restricted to a user-selected subset (validated: only approved, valid evidence survives). */
function contextWithSelectedEvidence(userId: string, evidenceIds?: string[] | null) {
  const ctx = loadApprovedContext(userId);
  if (evidenceIds?.length) {
    const unknown = evidenceIds.filter((id) => !ctx.evidence.some((e) => e.id === id));
    if (unknown.length) throw badRequest("Only approved evidence can be used in outreach", { unknown });
    ctx.evidence = ctx.evidence.filter((e) => evidenceIds.includes(e.id));
  }
  return ctx;
}

function resolveRecipient(userId: string, input: GenerateInput) {
  if (input.contactId) {
    const c = getOwned(schema.contacts, input.contactId, userId, "Contact");
    return { contactId: c.id, recipient: { name: c.name, role: c.role ?? null } };
  }
  const name = input.recipient?.name?.trim() || null;
  const role = input.recipient?.role?.trim() || null;
  return { contactId: null, recipient: name || role ? { name, role } : null };
}

export async function generateOutreach(userId: string, input: GenerateInput) {
  const { job, jdText } = loadJobForPrompt(userId, input.jobId);
  const ctx = contextWithSelectedEvidence(userId, input.evidenceIds);
  const { contactId, recipient } = resolveRecipient(userId, input);
  const ids = new IdMap();
  const facts = formatContextForPrompt(ctx, ids);
  const evidenceAliases = ctx.evidence.map((e) => ids.alias(e.id, "EV"));
  const company = job.companyName ?? "";
  const n = Math.min(3, Math.max(2, input.variantCount ?? 2));
  const charLimit = input.charLimit && input.charLimit > 0 ? input.charLimit : null;
  const recipientText = recipient ? `${recipient.name ?? "(name not given)"}${recipient.role ? `, ${recipient.role}` : ""}` : "";
  const prompt = [
    `DRAFT TYPE: ${OUTREACH_TYPE_LABEL[input.type]}`,
    `GUIDANCE: ${TYPE_GUIDANCE[input.type]}`,
    `ROLE: ${job.title}`,
    `COMPANY: ${company || "(company not stated — say so, do not guess)"}`,
    `TONE: ${input.tone || "professional"}`,
    charLimit ? `CHARACTER LIMIT: ${charLimit} characters per variant (hard limit)` : "CHARACTER LIMIT: none",
    `NUMBER OF VARIANTS: ${n}`,
    "",
    facts,
    "",
    untrusted("job_description", jdText.slice(0, 12000)),
    recipient ? untrusted("recipient", recipientText) : "RECIPIENT: none — use a neutral greeting.",
    input.userDraft?.trim() ? untrusted("user_draft", input.userDraft) : "",
  ]
    .filter((x) => x !== "")
    .join("\n");
  const r = await runStructured(
    userId,
    {
      workflow: "outreach_draft",
      schemaName: "outreach_draft",
      system: system(
        `Write ${n} distinct, editable variants of the requested outreach text for this job. Name the actual role and company exactly as given. Use only APPROVED evidence (cite aliases like EV1 in each variant's "evidence"). Never state salary figures, work authorisation / visa / sponsorship status, notice period, availability dates, email addresses, phone numbers or URLs: where they belong, insert clear placeholders such as "[add salary expectation]", "[add work authorisation status]", "[add notice period]" and list each under missing_info. Do not invent recipients, mutual connections or contact details. If a character limit is given, every variant must fit within it.`,
      ),
      prompt,
      schema: OutSchema,
      fixtureInput: { type: input.type, company, title: job.title, evidenceAliases, variantCount: n, charLimit, recipientName: recipient?.name ?? null, tone: input.tone ?? null },
    },
    {
      promptVersion: PROMPT_VERSION,
      jobId: job.id,
      inputRefs: { jobId: job.id, evidenceIds: ctx.evidence.map((e) => e.id), type: input.type },
      validate: (d: z.infer<typeof OutSchema>) => [
        ...(d.variants.length ? [] : ["at least one variant is required"]),
        ...d.variants.flatMap((v) => ids.unknown(v.evidence, "EV").map((a) => `unknown evidence id ${a}`)),
      ],
    },
  );
  const userText = [input.userDraft ?? "", recipientText].join("\n");
  const warnings: string[] = [...r.data.warnings];
  const missing = new Set<string>(r.data.missing_info.map((m) => m.placeholder?.trim() || `[add ${m.field}]`));
  const variants = r.data.variants.slice(0, 3).map((v, i) => {
    const stripped = stripUnseenContactDetails(v.content, prompt);
    const guarded = guardUnsupportedFacts(stripped.text, userText);
    for (const m of guarded.missing) missing.add(m);
    for (const p of findPlaceholders(guarded.text)) missing.add(p);
    const label = v.label || `Variant ${i + 1}`;
    if (stripped.removed.length) warnings.push(`${label}: removed contact details/links not in your inputs (${stripped.removed.map((d: ContactDetail) => d.value).join(", ")})`);
    if (guarded.replaced.length) warnings.push(`${label}: replaced ${guarded.replaced.length} unsupported salary/work-authorisation/notice statement(s) with placeholders`);
    const mention = mentionsCompanyAndRole(guarded.text, company, job.title);
    if (!mention.company) warnings.push(`${label}: does not name the company — edit before sending`);
    if (!mention.role) warnings.push(`${label}: does not name the role — edit before sending`);
    const lim = checkCharLimit(guarded.text, charLimit);
    if (!lim.withinLimit) warnings.push(`${label}: ${lim.length}/${lim.limit} characters — over the limit by ${lim.overBy}`);
    return { id: newId(), content: guarded.text, evidenceIds: uniq(ids.resolveAll(v.evidence)) };
  });
  const now = nowIso();
  const id = newId();
  getDb()
    .insert(schema.outreachDrafts)
    .values({
      id,
      userId,
      jobId: job.id,
      contactId,
      type: input.type,
      tone: input.tone ?? null,
      recipient,
      charLimit,
      content: variants[0].content,
      variants,
      evidenceIds: uniq(variants.flatMap((v) => v.evidenceIds)),
      missingInfo: [...missing],
      version: 1,
      parentId: null,
      status: "draft",
      model: r.model,
      promptVersion: r.promptVersion,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  audit(userId, "outreach.generate", "outreach_draft", id, { type: input.type, variants: variants.length });
  return { ...getDraftDetail(userId, id), warnings, isFixture: r.isFixture };
}

export interface ManualInput {
  jobId?: string | null;
  type: OutreachType;
  tone?: string | null;
  charLimit?: number | null;
  recipient?: { name?: string | null; role?: string | null } | null;
  contactId?: string | null;
  content: string;
  evidenceIds?: string[] | null;
}

/** Manual drafting (works without an AI provider). */
export function createManualDraft(userId: string, input: ManualInput) {
  if (input.jobId) getOwned(schema.jobs, input.jobId, userId, "Job");
  const ctxEvidence = input.evidenceIds?.length ? contextWithSelectedEvidence(userId, input.evidenceIds).evidence.map((e) => e.id) : [];
  const { contactId, recipient } = resolveRecipient(userId, { ...input, jobId: input.jobId ?? "" });
  const now = nowIso();
  const id = newId();
  getDb()
    .insert(schema.outreachDrafts)
    .values({
      id,
      userId,
      jobId: input.jobId ?? null,
      contactId,
      type: input.type,
      tone: input.tone ?? null,
      recipient,
      charLimit: input.charLimit && input.charLimit > 0 ? input.charLimit : null,
      content: input.content,
      variants: [],
      evidenceIds: ctxEvidence,
      missingInfo: findPlaceholders(input.content),
      version: 1,
      status: "draft",
      model: null,
      promptVersion: "manual",
      createdAt: now,
      updatedAt: now,
    })
    .run();
  audit(userId, "outreach.create_manual", "outreach_draft", id, { type: input.type });
  return getDraftDetail(userId, id);
}

/** Save an edit as a new revision (version + 1, parentId = family root). Earlier versions are never changed. */
export function saveRevision(userId: string, id: string, input: { content: string; evidenceIds?: string[] | null; charLimit?: number | null; tone?: string | null }) {
  const base = getOwned(schema.outreachDrafts, id, userId, "Draft");
  const family = familyOf(userId, base);
  const maxVersion = Math.max(...family.map((d) => d.version));
  const evidenceIds = input.evidenceIds ? (input.evidenceIds.length ? contextWithSelectedEvidence(userId, input.evidenceIds).evidence.map((e) => e.id) : []) : base.evidenceIds;
  const now = nowIso();
  const newRowId = newId();
  getDb()
    .insert(schema.outreachDrafts)
    .values({
      id: newRowId,
      userId,
      jobId: base.jobId,
      contactId: base.contactId,
      type: base.type,
      tone: input.tone !== undefined ? input.tone : base.tone,
      recipient: base.recipient,
      charLimit: input.charLimit !== undefined ? (input.charLimit && input.charLimit > 0 ? input.charLimit : null) : base.charLimit,
      content: input.content,
      variants: base.variants,
      evidenceIds,
      missingInfo: findPlaceholders(input.content),
      version: maxVersion + 1,
      parentId: rootIdOf(base),
      status: "draft",
      model: base.model,
      promptVersion: base.promptVersion,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  audit(userId, "outreach.revise", "outreach_draft", newRowId, { version: maxVersion + 1 });
  return getDraftDetail(userId, newRowId);
}

/** Manually record that the user sent this version themselves. Writes an outreach_sent application event. */
export function recordSent(userId: string, id: string, input: { channel: string; sentAt?: string | null; note?: string | null }) {
  const draft = getOwned(schema.outreachDrafts, id, userId, "Draft");
  if (draft.status === "sent") throw conflict("This version is already recorded as sent");
  const sentDate = input.sentAt ? new Date(input.sentAt) : new Date();
  if (isNaN(sentDate.getTime())) throw badRequest("Invalid sent date");
  const sentAt = sentDate.toISOString();
  const db = getDb();
  const now = nowIso();
  db.update(schema.outreachDrafts).set({ status: "sent", sentAt, sentChannel: input.channel, updatedAt: now }).where(eq(schema.outreachDrafts.id, draft.id)).run();
  let eventId: string | null = null;
  if (draft.jobId) {
    const app = ensurePrimaryApplication(userId, draft.jobId);
    eventId = newId();
    db.insert(schema.applicationEvents)
      .values({
        id: eventId,
        userId,
        applicationId: app.id,
        jobId: draft.jobId,
        type: "outreach_sent",
        occurredAt: sentAt,
        reason: input.note?.trim() || null,
        payload: { draftId: draft.id, draftType: draft.type, version: draft.version, channel: input.channel, recipientRole: draft.recipient?.role ?? null, manual: true },
        createdAt: now,
      })
      .run();
  }
  audit(userId, "outreach.record_sent", "outreach_draft", draft.id, { channel: input.channel });
  return { ...getDraftDetail(userId, draft.id), eventId };
}

export function deleteDraftFamily(userId: string, id: string) {
  const d = getOwned(schema.outreachDrafts, id, userId, "Draft");
  const family = familyOf(userId, d);
  const db = getDb();
  for (const f of family) db.delete(schema.outreachDrafts).where(and(eq(schema.outreachDrafts.id, f.id), eq(schema.outreachDrafts.userId, userId))).run();
  audit(userId, "outreach.delete", "outreach_draft", rootIdOf(d), { versions: family.length });
  return { deleted: family.length };
}

export function exportDraft(userId: string, id: string, format: "txt" | "md") {
  const d = getOwned(schema.outreachDrafts, id, userId, "Draft");
  const job = d.jobId ? findOwned(schema.jobs, d.jobId, userId) : null;
  const body = format === "md" ? outreachToMarkdown(d, job) : outreachToText(d.content);
  return { body, filename: outreachFilename(d.type, job, d.version, format) };
}

/** Saved contacts for the job/company plus search links the user opens themselves (never invented people). */
export function contactSuggestions(userId: string, jobId: string) {
  const job = getOwned(schema.jobs, jobId, userId, "Job");
  const db = getDb();
  const conds = [eq(schema.contacts.jobId, jobId)];
  if (job.companyId) conds.push(eq(schema.contacts.companyId, job.companyId));
  const contacts = db
    .select({ id: schema.contacts.id, name: schema.contacts.name, role: schema.contacts.role, origin: schema.contacts.origin, sourceUrl: schema.contacts.sourceUrl, linkedinUrl: schema.contacts.linkedinUrl })
    .from(schema.contacts)
    .where(and(eq(schema.contacts.userId, userId), or(...conds)))
    .all();
  return { contacts, searchLinks: contactSearchLinks(job.companyName, job.title) };
}
