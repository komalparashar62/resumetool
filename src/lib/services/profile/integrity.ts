import "server-only";
import { and, eq, ne } from "drizzle-orm";
import { getDb, schema } from "../../db";
import { assertedStage, maxClaimableStage, stageIndex } from "../../profile/rules";
import type { ProjectStatus } from "../../db/schema";
import { findOwned } from "../ownership";
import { isConfirmedMetricValue, stageExceeds } from "./pure";
import { nowIso } from "../../util";
import { markProfileChanged } from "../stale";

type Evidence = typeof schema.evidence.$inferSelect;

/** Approved, valid evidence for a project, excluding one evidence id. */
function otherApprovedProjectEvidence(userId: string, projectId: string, excludeId: string) {
  return getDb()
    .select({ outcomeStage: schema.evidence.outcomeStage, status: schema.evidence.status, invalidatedReason: schema.evidence.invalidatedReason })
    .from(schema.evidence)
    .where(and(eq(schema.evidence.userId, userId), eq(schema.evidence.parentType, "project"), eq(schema.evidence.parentId, projectId), eq(schema.evidence.status, "approved"), ne(schema.evidence.id, excludeId)))
    .all()
    .filter((e) => !e.invalidatedReason);
}

/**
 * Reasons an evidence item cannot be approved (empty = OK).
 * - Invalidated evidence (parent deleted) must be re-linked or edited first.
 * - Metrics need a confirmed value; unconfirmed metrics stay draft.
 * - A project-linked claim may not assert a stage beyond the project's claimable stage
 *   (project status raised only by separate approved evidence — see maxClaimableStage). A documented fact
 *   with an attached supporting document is itself the separate evidence and may establish a higher stage.
 */
export function evidenceApprovalErrors(userId: string, ev: Evidence): string[] {
  const errors: string[] = [];
  if (ev.invalidatedReason) errors.push(`This evidence is invalidated (${ev.invalidatedReason}). Link it to an existing record or set it to general before approving.`);
  const hasMetricShape = !!(ev.metricName || ev.metricUnit || ev.baseline || ev.metricValue);
  if (hasMetricShape && !isConfirmedMetricValue(ev.metricValue)) {
    errors.push("The metric has no confirmed value. Enter the exact value you can support, or remove the metric fields; unconfirmed metrics stay draft.");
  }
  if (ev.parentType === "project" && ev.parentId) {
    const project = findOwned(schema.projects, ev.parentId, userId);
    if (project) {
      const documentedFact = ev.kind === "fact" && !!ev.attachmentDocumentId;
      const claimable = maxClaimableStage(project.projectStatus, otherApprovedProjectEvidence(userId, project.id, ev.id));
      const textStage = assertedStage(ev.claim);
      const effective: ProjectStatus | null = stageIndex(textStage) > stageIndex(ev.outcomeStage ?? null) ? textStage : (ev.outcomeStage ?? null);
      if (!documentedFact && stageExceeds(effective, claimable)) {
        const statusText = project.projectStatus ? `"${project.projectStatus}"` : "not set";
        const what = effective === ev.outcomeStage ? `its outcome stage is "${effective}"` : `the claim text asserts a "${effective}" outcome`;
        errors.push(
          `Project "${project.name}" status is ${statusText} (highest claimable stage: ${claimable ?? "none"}), but ${what}. ` +
            `Update the project status if it really reached that stage, or approve separate supporting evidence (a documented fact with an attached document) first.`,
        );
      }
    }
  }
  return errors;
}

/**
 * After a project's status changes, approved evidence under it that now exceeds the claimable stage is
 * returned to draft. Returns warnings describing what changed.
 */
export function revalidateProjectEvidence(userId: string, projectId: string): string[] {
  const db = getDb();
  const rows = db
    .select()
    .from(schema.evidence)
    .where(and(eq(schema.evidence.userId, userId), eq(schema.evidence.parentType, "project"), eq(schema.evidence.parentId, projectId), eq(schema.evidence.status, "approved")))
    .all();
  const warnings: string[] = [];
  const demoted: string[] = [];
  for (const ev of rows) {
    const errs = evidenceApprovalErrors(userId, ev);
    if (errs.length) {
      db.update(schema.evidence).set({ status: "draft", approvedAt: null, updatedAt: nowIso() }).where(eq(schema.evidence.id, ev.id)).run();
      demoted.push(ev.id);
      warnings.push(`Evidence "${ev.claim.slice(0, 60)}" returned to draft: ${errs[0]}`);
    }
  }
  if (demoted.length) markProfileChanged(userId, demoted);
  return warnings;
}
