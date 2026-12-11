import { describe, it, expect, afterEach, vi } from "vitest";
import { createOpenAIProvider, GROQ_BASE_URL } from "@/lib/ai/openai";

type Call = { url: string; body: Record<string, any> };

function mockFetch(responses: Array<() => Response>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      const next = responses.shift();
      if (!next) throw new Error("unexpected fetch");
      return next();
    }),
  );
  return calls;
}

const ok = () =>
  new Response(JSON.stringify({ model: "openai/gpt-oss-120b", choices: [{ message: { content: '{"a":1}' }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status: 200 });
const fail = (status: number, message: string, headers?: Record<string, string>) => () => new Response(JSON.stringify({ error: { message } }), { status, headers });

const groq = () => createOpenAIProvider({ apiKey: "test", id: "groq", label: "Groq", requestTokenBudget: 8000, reasoningEffort: true });
const req = { system: "sys", prompt: "p".repeat(8000), jsonSchema: { type: "object" }, schemaName: "s", maxTokens: 16000, workflow: "w" };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("OpenAI-compatible adapter for Groq", () => {
  it("calls Groq with its default model, strict schema and low reasoning effort", async () => {
    const calls = mockFetch([ok]);
    await groq().generateRaw(req);
    expect(calls[0].url).toBe(`${GROQ_BASE_URL}/chat/completions`);
    expect(calls[0].body.model).toBe("openai/gpt-oss-120b");
    expect(calls[0].body.response_format.json_schema.strict).toBe(true);
    expect(calls[0].body.reasoning_effort).toBe("low");
  });

  it("keeps the full output budget, since Groq counts tokens actually used", async () => {
    const calls = mockFetch([ok]);
    await groq().generateRaw(req);
    expect(calls[0].body.max_completion_tokens).toBe(16000);
  });

  it("refuses up front when the input alone exceeds the limit", async () => {
    mockFetch([]);
    await expect(groq().generateRaw({ ...req, prompt: "p".repeat(40000) })).rejects.toMatchObject({ code: "provider_request_too_large" });
  });

  it("waits and retries once when rate limited with retry-after", async () => {
    const calls = mockFetch([fail(429, "slow down", { "retry-after": "1" }), ok]);
    await groq().generateRaw(req);
    expect(calls).toHaveLength(2);
  });

  it("reports a per-minute token rejection as a rate limit", async () => {
    mockFetch([fail(413, "Request too large on tokens per minute (TPM): Limit 8000")]);
    await expect(groq().generateRaw(req)).rejects.toMatchObject({ code: "provider_rate_limited" });
  });

  it("reports a Groq answer cut off at the token limit as truncated, not as a format error", async () => {
    mockFetch([fail(400, "max completion tokens reached before generating a valid document: the output was truncated to fit max_completion_tokens and is missing required content.")]);
    await expect(groq().generateRaw(req)).rejects.toMatchObject({ code: "provider_truncated" });
  });

  it("marks Groq's own schema validation failure as retryable invalid output", async () => {
    mockFetch([fail(400, "Generated JSON does not match the expected schema. Please adjust your prompt. See 'failed_generation' for more details.")]);
    await expect(groq().generateRaw(req)).rejects.toMatchObject({ code: "provider_invalid_output" });
  });

  it("leaves plain OpenAI requests unchanged", async () => {
    const calls = mockFetch([ok]);
    await createOpenAIProvider({ apiKey: "test" }).generateRaw(req);
    expect(calls[0].url).toBe("https://api.openai.com/v1/chat/completions");
    expect(calls[0].body.model).toBe("gpt-5");
    expect(calls[0].body.max_completion_tokens).toBe(16000);
    expect(calls[0].body.reasoning_effort).toBeUndefined();
  });
});
