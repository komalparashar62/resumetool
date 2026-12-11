import "server-only";
import { and, eq, gte, inArray } from "drizzle-orm";
import { getDb, schema } from "../db";
import { newId, nowIso } from "../util";
import { AppError, notConfigured } from "../errors";
import { getAIProvider } from "./provider";
import { toStrictJsonSchema } from "./jsonSchema";
import type { StructuredRequest, TextRequest } from "./types";

const DEFAULT_DAILY_LIMIT_USD = 20;
const MAX_ATTEMPTS = 3;

export interface RunMeta {
  jobId?: string | null;
  runId?: string | null;
  promptVersion: string;
  inputRefs?: Record<string, unknown>;
  /** Extra semantic validation (e.g. reject unknown evidence IDs). Return a list of error strings. */
  validate?: (data: any) => string[];
}

export interface RunResult<T> {
  data: T;
  provider: string;
  model: string;
  aiJobId: string;
  isFixture: boolean;
  promptVersion: string;
}

function userSettings(userId: string) {
  const p = getDb().select({ settings: schema.preferences.settings }).from(schema.preferences).where(eq(schema.preferences.userId, userId)).get();
  return p?.settings ?? {};
}

/** Enforce the user's daily AI cost limit (Settings → AI). */
export function checkCostLimit(userId: string) {
  const limit = userSettings(userId).ai?.dailyCostLimitUsd ?? Number(process.env.AI_DAILY_COST_LIMIT_USD || DEFAULT_DAILY_LIMIT_USD);
  const since = new Date(Date.now() - 86400_000).toISOString();
  const rows = getDb()
    .select({ cost: schema.aiJobs.costUsd })
    .from(schema.aiJobs)
    .where(and(eq(schema.aiJobs.userId, userId), gte(schema.aiJobs.createdAt, since)))
    .all();
  const spent = rows.reduce((s, r) => s + (r.cost ?? 0), 0);
  if (spent >= limit) {
    throw new AppError("cost_limit_reached", `Daily AI cost limit of $${limit.toFixed(2)} reached (estimated $${spent.toFixed(2)} in the last 24h). Raise it in Settings → AI or try later.`, 429, { spent, limit });
  }
}

function startJob(userId: string, workflow: string, meta: RunMeta, provider: string, model: string) {
  const id = newId();
  getDb()
    .insert(schema.aiJobs)
    .values({
      id,
      userId,
      jobId: meta.jobId ?? null,
      runId: meta.runId ?? null,
      workflow,
      status: "running",
      inputRefs: meta.inputRefs ?? {},
      provider,
      model,
      promptVersion: meta.promptVersion,
      startedAt: nowIso(),
      createdAt: nowIso(),
    })
    .run();
  return id;
}

function finishJob(id: string, patch: Partial<typeof schema.aiJobs.$inferInsert>) {
  getDb()
    .update(schema.aiJobs)
    .set({ ...patch, finishedAt: nowIso() })
    .where(eq(schema.aiJobs.id, id))
    .run();
}

function extractJson(text: string): unknown {
  const t = text.trim();
  try {
    return JSON.parse(t);
  } catch {
    const start = t.indexOf("{");
    const end = t.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(t.slice(start, end + 1));
    throw new Error("Response was not valid JSON");
  }
}

/**
 * Run a structured AI workflow: schema-validated JSON, bounded retries with validation feedback,
 * cost limit, and a persisted ai_jobs record. Throws AppError('provider_not_configured') if no provider.
 * AI output is untrusted: callers must still check IDs/claims (use meta.validate).
 */
export async function runStructured<T>(userId: string, req: StructuredRequest<T>, meta: RunMeta): Promise<RunResult<T>> {
  const provider = getAIProvider(userId);
  if (!provider) throw notConfigured("AI provider", "No AI provider is configured. Add an Anthropic, OpenAI or Groq key in Settings → Providers. Manual editing remains available.");
  if (!provider.isFixture) checkCostLimit(userId);
  const jobId = startJob(userId, req.workflow, meta, provider.id, provider.model);
  const jsonSchema = toStrictJsonSchema(req.schema);
  const settings = userSettings(userId);
  const maxTokens = req.maxTokens ?? settings.ai?.maxTokens ?? 16000;
  let prompt = req.prompt;
  let inTok = 0;
  let outTok = 0;
  let cost = 0;
  let lastErr = "";
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const r = await provider.generateRaw({
        system: req.system,
        prompt,
        jsonSchema,
        schemaName: req.schemaName,
        maxTokens,
        effort: req.effort ?? settings.ai?.effort,
        workflow: req.workflow,
        fixtureInput: req.fixtureInput,
      });
      inTok += r.usage.inputTokens;
      outTok += r.usage.outputTokens;
      cost += r.usage.costUsd ?? 0;
      let parsed: unknown;
      try {
        parsed = extractJson(r.text);
      } catch (e) {
        lastErr = (e as Error).message;
        prompt = `${req.prompt}\n\nYour previous response was not valid JSON. Respond only with JSON matching the schema.`;
        continue;
      }
      const result = req.schema.safeParse(parsed);
      if (!result.success) {
        lastErr = result.error.issues
          .slice(0, 8)
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; ");
        prompt = `${req.prompt}\n\nYour previous response failed schema validation: ${lastErr}. Fix these problems.`;
        continue;
      }
      const semantic = meta.validate?.(result.data) ?? [];
      if (semantic.length) {
        lastErr = semantic.slice(0, 10).join("; ");
        prompt = `${req.prompt}\n\nYour previous response had invalid content: ${lastErr}. Use only the IDs provided and fix these problems.`;
        continue;
      }
      finishJob(jobId, { status: "succeeded", attempts: attempt, inputTokens: inTok, outputTokens: outTok, costUsd: cost, model: r.model });
      return { data: result.data, provider: provider.id, model: r.model, aiJobId: jobId, isFixture: provider.isFixture, promptVersion: meta.promptVersion };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (err instanceof AppError && err.code === "provider_invalid_output" && attempt < MAX_ATTEMPTS) {
        lastErr = message;
        prompt = `${req.prompt}\n\nYour previous response did not match the required JSON schema. Respond only with JSON that follows the schema exactly.`;
        continue;
      }
      finishJob(jobId, { status: "failed", attempts: attempt, error: message, inputTokens: inTok, outputTokens: outTok, costUsd: cost });
      throw err;
    }
  }
  finishJob(jobId, { status: "failed", attempts: MAX_ATTEMPTS, error: `Invalid AI output: ${lastErr}`, inputTokens: inTok, outputTokens: outTok, costUsd: cost });
  throw new AppError("ai_invalid_output", `The AI returned invalid output after ${MAX_ATTEMPTS} attempts (${lastErr}). Your existing work is unchanged; try again or edit manually.`, 502);
}

/** Free-text generation (chat). Still tracked and cost-limited. */
export async function runText(userId: string, req: TextRequest, meta: RunMeta): Promise<{ text: string; model: string; provider: string; isFixture: boolean; aiJobId: string }> {
  const provider = getAIProvider(userId);
  if (!provider) throw notConfigured("AI provider");
  if (!provider.isFixture) checkCostLimit(userId);
  const jobId = startJob(userId, req.workflow, meta, provider.id, provider.model);
  try {
    const r = await provider.generateText(req);
    finishJob(jobId, { status: "succeeded", attempts: 1, inputTokens: r.usage.inputTokens, outputTokens: r.usage.outputTokens, costUsd: r.usage.costUsd ?? 0, model: r.model });
    return { text: r.text, model: r.model, provider: provider.id, isFixture: provider.isFixture, aiJobId: jobId };
  } catch (err) {
    finishJob(jobId, { status: "failed", attempts: 1, error: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}

/** Mark tasks left running by a previous process as failed (called at startup). */
export function recoverInterruptedTasks() {
  const db = getDb();
  const now = nowIso();
  db.update(schema.aiJobs).set({ status: "failed", error: "Interrupted: the app stopped while this task was running. Retry it.", finishedAt: now }).where(inArray(schema.aiJobs.status, ["running", "queued"])).run();
  db.update(schema.runs).set({ status: "failed", updatedAt: now }).where(inArray(schema.runs.status, ["running", "queued"])).run();
  for (const col of ["analysisStatus", "resumeStatus", "researchStatus", "prepStatus"] as const) {
    db.update(schema.jobs)
      .set({ [col]: "failed" })
      .where(inArray(schema.jobs[col], ["running", "queued"]))
      .run();
  }
  db.update(schema.researchVersions).set({ status: "failed", error: "Interrupted by app restart" }).where(inArray(schema.researchVersions.status, ["running", "queued"])).run();
  db.update(schema.countryResearch).set({ status: "failed", error: "Interrupted by app restart" }).where(inArray(schema.countryResearch.status, ["running", "queued"])).run();
}
