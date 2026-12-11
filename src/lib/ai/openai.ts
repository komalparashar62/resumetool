import "server-only";
import type { AIProvider, TextRequest } from "./types";
import { AppError } from "../errors";

export const DEFAULT_OPENAI_MODEL = "gpt-5";
export const GROQ_BASE_URL = "https://api.groq.com/openai/v1";
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
/** Groq free-tier tokens-per-minute limit for the gpt-oss models. A paid plan can raise it with GROQ_TPM_LIMIT. */
export const DEFAULT_GROQ_TPM = 8000;

interface Options {
  apiKey: string;
  model?: string;
  baseUrl?: string;
  /** Provider id and display name; OpenAI-compatible services such as Groq reuse this adapter. */
  id?: "openai" | "groq";
  label?: string;
  /**
   * Per-minute token limit of the account (Groq free tier: 8,000). A request whose input alone would not fit
   * is refused up front with a clear message. The output budget is NOT shrunk to fit: Groq counts tokens
   * actually used, and a smaller output budget only truncates long answers. Unset means no check.
   */
  requestTokenBudget?: number;
  /** Send reasoning_effort (supported by gpt-oss and OpenAI reasoning models). */
  reasoningEffort?: boolean;
}

/** Rough token estimate (about 4 characters per token for English text), used only to size requests. */
function estimateTokens(...parts: string[]): number {
  return Math.ceil(parts.reduce((n, p) => n + p.length, 0) / 4);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** OpenAI Chat Completions adapter (structured outputs via json_schema). Model is user-configurable. */
export function createOpenAIProvider(opts: Options): AIProvider {
  const id = opts.id ?? "openai";
  const label = opts.label ?? "OpenAI";
  const model = opts.model || (id === "groq" ? DEFAULT_GROQ_MODEL : DEFAULT_OPENAI_MODEL);
  const base = (opts.baseUrl || (id === "groq" ? GROQ_BASE_URL : "https://api.openai.com/v1")).replace(/\/$/, "");

  /** Refuse a request whose input alone cannot fit the per-minute token limit; otherwise keep the requested output budget. */
  function outputBudget(requested: number, ...inputText: string[]): number {
    if (!opts.requestTokenBudget) return requested;
    const input = estimateTokens(...inputText) + 200; // margin for message framing and the JSON schema wrapper
    const room = opts.requestTokenBudget - input;
    if (room < 1024) {
      throw new AppError(
        "provider_request_too_large",
        `This task needs more text than ${label}'s limit of ${opts.requestTokenBudget.toLocaleString()} tokens per minute allows (about ${input.toLocaleString()} tokens of input). Try a shorter job description or fewer selected facts, or edit manually.`,
        413,
      );
    }
    return requested;
  }

  async function call(payload: Record<string, unknown>, retried = false): Promise<{ text: string; usage: { inputTokens: number; outputTokens: number; costUsd: null }; model: string }> {
    let res: Response;
    try {
      res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${opts.apiKey}` },
        body: JSON.stringify({ model, ...payload }),
        signal: AbortSignal.timeout(10 * 60 * 1000),
      });
    } catch {
      throw new AppError("provider_unavailable", `Could not reach the ${label} API (network error).`, 502);
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, any>;
    const apiMessage = String(data?.error?.message ?? "unknown");
    if (res.status === 401) throw new AppError("provider_auth_failed", `${label} rejected the API key.`, 502);
    if (res.status === 429 || (res.status === 413 && /rate|tokens per minute|TPM/i.test(apiMessage))) {
      // Per-minute limits reset quickly: wait once if the service says how long, then give up with a clear message.
      const wait = Number(res.headers.get("retry-after"));
      if (!retried && res.status === 429 && wait > 0 && wait <= 60) {
        await sleep(wait * 1000);
        return call(payload, true);
      }
      throw new AppError("provider_rate_limited", `${label} rate limit reached (${apiMessage}). Wait a minute and try again.`, 429);
    }
    // Groq checks structured output on its side and rejects a response that breaks the schema; that is a bad
    // generation, not a bad request, so the caller may retry it like any other invalid output.
    if (res.status === 400 && /max completion tokens reached|output was truncated/i.test(apiMessage)) {
      throw new AppError("provider_truncated", "The AI response was cut off (token limit).", 502);
    }
    if (res.status === 400 && /does not match the expected schema|failed_generation|json_validate_failed/i.test(`${apiMessage} ${data?.error?.code ?? ""}`)) {
      throw new AppError("provider_invalid_output", `${label} produced output that did not match the required format.`, 502);
    }
    if (!res.ok) throw new AppError("provider_error", `${label} API error ${res.status}: ${apiMessage}`, 502);
    const choice = data.choices?.[0];
    if (choice?.message?.refusal) throw new AppError("provider_refusal", "The AI provider declined this request.", 422);
    if (choice?.finish_reason === "length") throw new AppError("provider_truncated", "The AI response was cut off (token limit).", 502);
    const usage = { inputTokens: data.usage?.prompt_tokens ?? 0, outputTokens: data.usage?.completion_tokens ?? 0, costUsd: null };
    return { text: String(choice?.message?.content ?? ""), usage, model: String(data.model ?? model) };
  }

  const effortParam = (effort?: string) => (opts.reasoningEffort ? { reasoning_effort: effort === "high" || effort === "medium" ? effort : "low" } : {});

  return {
    id,
    model,
    isFixture: false,
    async generateRaw({ system, prompt, jsonSchema, schemaName, maxTokens, effort }) {
      const schemaText = JSON.stringify(jsonSchema);
      return call({
        max_completion_tokens: outputBudget(maxTokens, system, prompt, schemaText),
        ...effortParam(effort),
        messages: [
          { role: "system", content: system },
          { role: "user", content: prompt },
        ],
        response_format: { type: "json_schema", json_schema: { name: schemaName.replace(/[^a-zA-Z0-9_-]/g, "_"), schema: jsonSchema, strict: true } },
      });
    },
    async generateText(req: TextRequest) {
      return call({
        max_completion_tokens: outputBudget(req.maxTokens ?? 8000, req.system, ...req.messages.map((m) => m.content)),
        ...effortParam(req.effort),
        messages: [{ role: "system", content: req.system }, ...req.messages],
      });
    },
    async test() {
      try {
        // Reasoning models spend part of the budget thinking, so allow enough room for a one-word reply.
        const r = await this.generateText({ workflow: "provider_test", system: "Reply with OK.", messages: [{ role: "user", content: "Connection test" }], maxTokens: 500 });
        return { ok: true, message: `Connected to ${label} (${r.model}).` };
      } catch (e) {
        return { ok: false, message: e instanceof Error ? e.message : String(e) };
      }
    },
  };
}
