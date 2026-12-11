import "server-only";
import { and, desc, eq, inArray, like, or } from "drizzle-orm";
import { getDb, schema } from "../../db";
import type { ApprovalStatus, FactSource } from "../../db/schema";
import { newId, nowIso } from "../../util";
import { badRequest, notFound } from "../../errors";
import { audit } from "../../audit";
import { getOwned, findOwned } from "../ownership";
import { markProfileChanged } from "../stale";
import { recordEvidenceRevision } from "../context";
import { TYPE_LABEL, TYPE_TO_PARENT, PARENT_TABLE, type RecordType } from "./schemas";
import { evidenceApprovalErrors, revalidateProjectEvidence } from "./integrity";

export const TABLES = {
  experiences: schema.experiences,
  education: schema.education,
  certifications: schema.certifications,
  skills: schema.skills,
  projects: schema.projects,
  evidence: schema.evidence,
  stories: schema.stories,
} as const;

export type AnyRecord = Record<string, any> & { id: string; userId: string; status: ApprovalStatus; revision: number; uncertainFields: string[] };

export interface CreateMeta {
  source?: FactSource;
  status?: ApprovalStatus;
  confidence?: number | null;
  sourceSpan?: string | null;
  uncertainFields?: string[];
}

function table(type: RecordType): any {
  const t = TABLES[type];
  if (!t) throw notFound("Record type");
  return t;
}

export function getRecord(userId: string, type: RecordType, id: string): AnyRecord {
  return getOwned(table(type), id, userId, TYPE_LABEL[type]) as AnyRecord;
}

export function listRecords(userId: string, type: RecordType, opts: { includeArchived?: boolean; status?: ApprovalStatus } = {}): AnyRecord[] {
  const t = table(type);
  const conds = [eq(t.userId, userId)];
  if (opts.status) conds.push(eq(t.status, opts.status));
  const rows = getDb()
    .select()
    .from(t)
    .where(and(...conds))
    .orderBy(desc(t.updatedAt))
    .all() as AnyRecord[];
  return opts.includeArchived || opts.status ? rows : rows.filter((r) => r.status !== "archived");
}

/** Validate references to other records (never trust client IDs). */
function checkReferences(userId: string, type: RecordType, values: Record<string, any>) {
  if (type === "projects" && values.experienceId) {
    if (!findOwned(schema.experiences, values.experienceId, userId)) throw badRequest("Linked experience not found");
  }
  if (type === "evidence") {
    const pt = values.parentType;
    if (pt !== undefined || values.parentId !== undefined) {
      const parentTable = pt ? PARENT_TABLE[pt] : undefined;
      if (pt === "general" && values.parentId) throw badRequest("General evidence cannot have a parent record");
      if (parentTable && values.parentId && !findOwned(TABLES[parentTable] as any, values.parentId, userId)) throw badRequest(`Parent ${pt} not found`);
    }
  }
  if (type === "stories" && values.evidenceIds?.length) {
    const found = getDb()
      .select({ id: schema.evidence.id })
      .from(schema.evidence)
      .where(and(eq(schema.evidence.userId, userId), inArray(schema.evidence.id, values.evidenceIds)))
      .all();
    if (found.length !== new Set(values.evidenceIds).size) throw badRequest("One or more referenced evidence items were not found");
  }
}

export function createRecord(userId: string, type: RecordType, input: Record<string, any>, meta: CreateMeta = {}): AnyRecord {
  const values: Record<string, any> = { ...input };
  if (type === "evidence") {
    if (!values.parentId) values.parentType = "general";
    if (values.parentId && !values.parentType) throw badRequest("parentType is required when parentId is given");
  }
  checkReferences(userId, type, values);
  const now = nowIso();
  const id = newId();
  for (const k of Object.keys(values)) if (values[k] === undefined) delete values[k];
  getDb()
    .insert(table(type))
    .values({
      ...values,
      id,
      userId,
      status: meta.status ?? "draft",
      source: meta.source ?? "manual",
      confidence: meta.confidence ?? null,
      sourceSpan: meta.sourceSpan ?? null,
      uncertainFields: meta.uncertainFields ?? [],
      revision: 1,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  const row = getRecord(userId, type, id);
  if (type === "evidence") recordEvidenceRevision(userId, row as any);
  audit(userId, "profile.create", type, id, { source: meta.source ?? "manual" });
  return row;
}

/** Evidence IDs whose parent is the given record. */
export function childEvidenceIds(userId: string, type: RecordType, id: string): string[] {
  const parentType = TYPE_TO_PARENT[type];
  if (!parentType) return [];
  return getDb()
    .select({ id: schema.evidence.id })
    .from(schema.evidence)
    .where(and(eq(schema.evidence.userId, userId), eq(schema.evidence.parentType, parentType), eq(schema.evidence.parentId, id)))
    .all()
    .map((r) => r.id);
}

function markStoriesCitingStale(userId: string, evidenceIds: string[]) {
  if (!evidenceIds.length) return;
  getDb()
    .update(schema.stories)
    .set({ stale: true })
    .where(and(eq(schema.stories.userId, userId), or(...evidenceIds.map((e) => like(schema.stories.evidenceIds, `%"${e}"%`)))))
    .run();
}

/**
 * Update a record. Edited fields are removed from `uncertainFields` (the user has now confirmed them).
 * Evidence: bumps revision, records an immutable revision snapshot, re-validates approval and marks dependents stale.
 */
export function updateRecord(userId: string, type: RecordType, id: string, patch: Record<string, any>): { record: AnyRecord; warnings: string[] } {
  const before = getRecord(userId, type, id);
  const values: Record<string, any> = {};
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) values[k] = v;
  if (type === "evidence") {
    if (values.parentType === "general") values.parentId = null;
    const merged = { parentType: values.parentType ?? before.parentType, parentId: "parentId" in values ? values.parentId : before.parentId };
    if (merged.parentType !== "general" && !merged.parentId && "parentId" in values && values.parentId === null) merged.parentType = "general";
    checkReferences(userId, type, merged);
    delete values.parentType;
    delete values.parentId;
    if (merged.parentType !== before.parentType) values.parentType = merged.parentType;
    if (merged.parentId !== before.parentId) values.parentId = merged.parentId;
    // Re-linking invalidated evidence to an existing record restores it.
    if (before.invalidatedReason && merged.parentId && merged.parentId !== before.parentId) values.invalidatedReason = null;
    if (before.invalidatedReason && merged.parentType === "general" && "parentType" in patch) values.invalidatedReason = null;
  } else checkReferences(userId, type, values);
  if (type === "projects" && values.experienceId === id) throw badRequest("Invalid experience link");
  const touched = Object.keys(values);
  if (touched.length === 0) return { record: before, warnings: [] };
  // Editing a field confirms it; extraction-level flags (unverified source, low confidence) stay visible.
  values.uncertainFields = (before.uncertainFields ?? []).filter((f) => !touched.includes(f) && !(f === "parentId" && touched.includes("parentType"))) as string[];
  values.revision = before.revision + 1;
  values.updatedAt = nowIso();
  const t = table(type);
  getDb().update(t).set(values).where(and(eq(t.id, id), eq(t.userId, userId))).run();
  let record = getRecord(userId, type, id);
  const warnings: string[] = [];

  if (type === "evidence") {
    recordEvidenceRevision(userId, record as any);
    if (before.status === "approved") {
      const errs = evidenceApprovalErrors(userId, record as any);
      if (errs.length) {
        getDb().update(t).set({ status: "draft", approvedAt: null }).where(eq(t.id, id)).run();
        record = getRecord(userId, type, id);
        warnings.push(`Returned to draft because it can no longer be approved: ${errs.join(" ")}`);
      }
      markProfileChanged(userId, [id]);
    } else markStoriesCitingStale(userId, [id]);
  } else if (before.status === "approved" && type !== "stories") {
    const children = childEvidenceIds(userId, type, id);
    if (type === "projects" && "projectStatus" in values) warnings.push(...revalidateProjectEvidence(userId, id));
    markProfileChanged(userId, children);
  } else if (type === "projects" && "projectStatus" in values) {
    warnings.push(...revalidateProjectEvidence(userId, id));
  }
  audit(userId, "profile.update", type, id, { fields: touched });
  return { record, warnings };
}

export interface DeleteImpact {
  type: RecordType;
  id: string;
  label: string;
  dependentEvidence: { id: string; claim: string; status: string }[];
  linkedProjects: { id: string; name: string }[];
  resumes: { total: number; submitted: number };
  stories: { id: string; title: string }[];
  outreachDrafts: number;
  message: string;
}

function recordLabel(type: RecordType, r: AnyRecord): string {
  switch (type) {
    case "experiences":
      return `${r.title} at ${r.employer}`;
    case "education":
      return [r.degree, r.institution].filter(Boolean).join(", ");
    case "evidence":
      return r.claim.length > 80 ? r.claim.slice(0, 79) + "…" : r.claim;
    case "stories":
      return r.title;
    default:
      return r.name;
  }
}

function citing(col: any, ids: string[]) {
  return or(...ids.map((e) => like(col, `%"${e}"%`)));
}

/** Impact of deleting a record: dependent evidence, resumes and stories that cite it. Shown before confirmation. */
export function deleteImpact(userId: string, type: RecordType, id: string): DeleteImpact {
  const r = getRecord(userId, type, id);
  const db = getDb();
  const depIds = type === "evidence" ? [id] : childEvidenceIds(userId, type, id);
  const dependentEvidence =
    type === "evidence" || !depIds.length
      ? []
      : db
          .select({ id: schema.evidence.id, claim: schema.evidence.claim, status: schema.evidence.status })
          .from(schema.evidence)
          .where(and(eq(schema.evidence.userId, userId), inArray(schema.evidence.id, depIds)))
          .all();
  const linkedProjects =
    type === "experiences"
      ? db
          .select({ id: schema.projects.id, name: schema.projects.name })
          .from(schema.projects)
          .where(and(eq(schema.projects.userId, userId), eq(schema.projects.experienceId, id)))
          .all()
      : [];
  let resumes = { total: 0, submitted: 0 };
  let stories: { id: string; title: string }[] = [];
  let outreachDrafts = 0;
  if (depIds.length) {
    const rv = db
      .select({ status: schema.resumeVersions.status })
      .from(schema.resumeVersions)
      .where(and(eq(schema.resumeVersions.userId, userId), citing(schema.resumeVersions.evidenceIds, depIds)))
      .all();
    resumes = { total: rv.length, submitted: rv.filter((x) => x.status === "submitted").length };
    stories = db
      .select({ id: schema.stories.id, title: schema.stories.title })
      .from(schema.stories)
      .where(and(eq(schema.stories.userId, userId), citing(schema.stories.evidenceIds, depIds)))
      .all();
    outreachDrafts = db
      .select({ id: schema.outreachDrafts.id })
      .from(schema.outreachDrafts)
      .where(and(eq(schema.outreachDrafts.userId, userId), citing(schema.outreachDrafts.evidenceIds, depIds)))
      .all().length;
  }
  const parts: string[] = [];
  if (dependentEvidence.length) parts.push(`${dependentEvidence.length} evidence item(s) will be unlinked and flagged as invalidated (they will no longer be used as facts until you re-link them)`);
  if (linkedProjects.length) parts.push(`${linkedProjects.length} project(s) will be unlinked from this role`);
  if (resumes.total) parts.push(`${resumes.total - resumes.submitted} draft resume(s) citing it will be marked stale; ${resumes.submitted} submitted resume snapshot(s) stay unchanged`);
  if (stories.length) parts.push(`${stories.length} story/stories citing it will be marked stale`);
  if (outreachDrafts) parts.push(`${outreachDrafts} outreach draft(s) citing it will be marked stale`);
  return {
    type,
    id,
    label: recordLabel(type, r),
    dependentEvidence,
    linkedProjects,
    resumes,
    stories,
    outreachDrafts,
    message: parts.length ? parts.join(". ") + "." : "Nothing else depends on this record.",
  };
}

/**
 * Delete a record. Dependent evidence is never deleted: it is unlinked (`parentId = null`) and flagged
 * with `invalidatedReason`; dependents are marked stale. Submitted resume snapshots are never modified.
 */
export function deleteRecord(userId: string, type: RecordType, id: string): DeleteImpact {
  const impact = deleteImpact(userId, type, id);
  const db = getDb();
  const t = table(type);
  if (type === "evidence") {
    const ev = getRecord(userId, "evidence", id);
    db.update(schema.miningQuestions).set({ draftEvidenceId: null }).where(and(eq(schema.miningQuestions.userId, userId), eq(schema.miningQuestions.draftEvidenceId, id))).run();
    db.delete(t).where(and(eq(t.id, id), eq(t.userId, userId))).run();
    if (ev.status === "approved") markProfileChanged(userId, [id]);
    else markStoriesCitingStale(userId, [id]);
  } else {
    const depIds = impact.dependentEvidence.map((e) => e.id);
    const now = nowIso();
    const reason = `Parent ${TYPE_LABEL[type].toLowerCase()} "${impact.label}" was deleted on ${now.slice(0, 10)}`;
    if (depIds.length) {
      db.update(schema.evidence)
        .set({ invalidatedReason: reason, parentId: null, updatedAt: now })
        .where(and(eq(schema.evidence.userId, userId), inArray(schema.evidence.id, depIds)))
        .run();
    }
    const wasApproved = getRecord(userId, type, id).status === "approved";
    db.delete(t).where(and(eq(t.id, id), eq(t.userId, userId))).run();
    if (depIds.length || wasApproved) markProfileChanged(userId, depIds);
  }
  audit(userId, "profile.delete", type, id, { dependentEvidence: impact.dependentEvidence.length });
  return impact;
}

export type StatusAction = "approve" | "reject" | "archive" | "restore";

/**
 * Change approval status. Approval is always explicit; evidence approval enforces integrity rules
 * (claimable stage, confirmed metrics, not invalidated). Returns per-item results; failures don't abort others.
 */
export function setStatus(userId: string, items: { type: RecordType; id: string }[], action: StatusAction) {
  const results: { type: RecordType; id: string; ok: boolean; status?: ApprovalStatus; errors?: string[] }[] = [];
  const changedEvidence: string[] = [];
  let changedFacts = false;
  const db = getDb();
  for (const it of items) {
    try {
      const r = getRecord(userId, it.type, it.id);
      const t = table(it.type);
      const now = nowIso();
      let set: Record<string, any>;
      if (action === "approve") {
        if (it.type === "evidence") {
          const errs = evidenceApprovalErrors(userId, r as any);
          if (errs.length) {
            results.push({ type: it.type, id: it.id, ok: false, errors: errs });
            continue;
          }
        }
        set = { status: "approved", approvedAt: now, archivedAt: null };
      } else if (action === "reject") set = { status: "rejected", approvedAt: null };
      else if (action === "archive") set = { status: "archived", archivedAt: now };
      else set = { status: "draft", archivedAt: null, approvedAt: null };
      db.update(t)
        .set({ ...set, updatedAt: now })
        .where(and(eq(t.id, it.id), eq(t.userId, userId)))
        .run();
      if (r.status === "approved" || action === "approve") {
        changedFacts = true;
        if (it.type === "evidence") changedEvidence.push(it.id);
        else if (it.type !== "stories") changedEvidence.push(...childEvidenceIds(userId, it.type, it.id));
      }
      results.push({ type: it.type, id: it.id, ok: true, status: set.status });
      audit(userId, `profile.${action}`, it.type, it.id);
    } catch (e) {
      results.push({ type: it.type, id: it.id, ok: false, errors: [e instanceof Error ? e.message : String(e)] });
    }
  }
  if (changedFacts) markProfileChanged(userId, changedEvidence);
  return { results, succeeded: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length };
}
