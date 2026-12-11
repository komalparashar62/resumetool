import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "../../db";
import { badRequest } from "../../errors";
import { runStructured } from "../../ai/run";
import { system } from "../../ai/prompts";
import { IdMap } from "../context";
import { createRecord } from "./records";
import { evidenceHasResult, stripImpliedLaunch, stripInventedNumbers } from "./pure";

export const STORY_DRAFT_VERSION = "story_draft@1";

export const StoryDraftSchema = z.object({
  title: z.string(),
  situation: z.string().nullable(),
  task: z.string().nullable(),
  action: z.string().nullable(),
  result: z.string().nullable(),
  tags: z.array(z.string()),
  potential_questions: z.array(z.string()),
  evidence_ids: z.array(z.string()),
});

/**
 * Draft a STAR story from selected APPROVED evidence. The result is null ("not recorded") unless the evidence
 * itself records a result; numbers not present in the evidence are stripped. Saved as a draft story.
 */
export async function draftStory(userId: string, evidenceIds: string[]) {
  const unique = [...new Set(evidenceIds)];
  if (!unique.length) throw badRequest("Select at least one approved evidence item");
  const rows = getDb()
    .select()
    .from(schema.evidence)
    .where(and(eq(schema.evidence.userId, userId), inArray(schema.evidence.id, unique)))
    .all();
  if (rows.length !== unique.length) throw badRequest("One or more evidence items were not found");
  const notUsable = rows.filter((r) => r.status !== "approved" || r.invalidatedReason);
  if (notUsable.length) throw badRequest("Only approved, valid evidence can be used to draft a story. Approve the selected items first.", { evidenceIds: notUsable.map((r) => r.id) });
  const ids = new IdMap();
  const lines = rows.map((ev) => {
    const metric = ev.metricValue ? ` Metric: ${ev.metricName ?? ""} ${ev.metricValue}${ev.metricUnit ? " " + ev.metricUnit : ""}${ev.timeframe ? ` over ${ev.timeframe}` : ""}${ev.baseline ? ` (baseline ${ev.baseline})` : ""}.` : " No result/metric recorded.";
    return `[${ids.alias(ev.id, "EV")}] (contribution: ${ev.contribution}${ev.outcomeStage ? `; stage: ${ev.outcomeStage}` : ""}) ${ev.claim}.${metric}${ev.supportingNote ? ` Note: ${ev.supportingNote}` : ""}`;
  });
  const evidenceText = rows.map((r) => [r.claim, r.metricValue, r.metricUnit, r.timeframe, r.baseline, r.supportingNote].filter(Boolean).join(" ")).join("\n");
  const hasResult = rows.some((r) => evidenceHasResult(r));
  const r = await runStructured(
    userId,
    {
      workflow: "story_draft",
      schemaName: "story_draft",
      system: system(
        `Draft a STAR interview story (situation, task, action, result) using ONLY the approved evidence below. ` +
          `Keep the candidate's contribution accurate: if contribution is "team", say "we"/"the team" and the candidate's part; never upgrade team work to individual work. ` +
          `If the evidence records no result or metric, set result to null — never invent results, numbers, launches or outcomes. ` +
          `Add a few tags and 2-4 interview questions this story could answer. evidence_ids must list the aliases used.`,
      ),
      prompt: `APPROVED EVIDENCE:\n${lines.join("\n")}`,
      schema: StoryDraftSchema,
      fixtureInput: { evidence: rows.map((ev) => ({ alias: ids.aliasOf(ev.id), claim: ev.claim, metricValue: ev.metricValue, metricUnit: ev.metricUnit })) },
    },
    { promptVersion: STORY_DRAFT_VERSION, validate: (d) => ids.unknown(d.evidence_ids, "EV").map((a) => `unknown evidence id ${a}`) },
  );
  const flags: string[] = [];
  const guard = (field: string, v: string | null) => {
    if (!v) return null;
    const launch = stripImpliedLaunch(v, evidenceText);
    for (const _s of launch.removedSentences) flags.push(`${field}: removed a sentence implying a launch not recorded in the evidence`);
    const n = stripInventedNumbers(launch.text, evidenceText);
    for (const x of n.removed) flags.push(`${field}: removed "${x}" — not in the evidence`);
    return n.text.trim() || null;
  };
  let result: string | null = null;
  if (!hasResult) {
    if (r.data.result) flags.push("Result left empty: the selected evidence records no result. Add one only if you can support it.");
  } else result = guard("Result", r.data.result);
  const story = createRecord(
    userId,
    "stories",
    {
      title: (r.data.title || "Untitled story").slice(0, 300),
      situation: guard("Situation", r.data.situation),
      task: guard("Task", r.data.task),
      action: guard("Action", r.data.action),
      result,
      evidenceIds: unique,
      tags: r.data.tags.map((t) => t.trim()).filter(Boolean).slice(0, 20),
      potentialQuestions: r.data.potential_questions.map((t) => t.trim()).filter(Boolean).slice(0, 20),
    },
    { source: "ai", status: "draft", uncertainFields: result ? [] : ["result"] },
  );
  return { story, flags, hasResult, isFixture: r.isFixture, model: r.model, promptVersion: r.promptVersion };
}
