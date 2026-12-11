import type { ZodType } from "zod";

export interface AIUsage {
  inputTokens: number;
  outputTokens: number;
  costUsd: number | null;
}

export interface StructuredRequest<T> {
  workflow: string;
  system: string;
  prompt: string;
  schema: ZodType<T>;
  schemaName: string;
  maxTokens?: number;
  effort?: "low" | "medium" | "high";
  /** Raw input object for the test fixture provider; real providers ignore it. */
  fixtureInput?: unknown;
}

export interface TextRequest {
  workflow: string;
  system: string;
  messages: { role: "user" | "assistant"; content: string }[];
  maxTokens?: number;
  effort?: "low" | "medium" | "high";
  fixtureInput?: unknown;
}

export interface WebSearchHit {
  url: string;
  title: string;
  snippet: string | null;
  publishedAt: string | null;
}

export interface AIProvider {
  id: "anthropic" | "openai" | "groq" | "fixture";
  model: string;
  /** True only for the deterministic test-fixture provider. Its output must never be presented as real. */
  isFixture: boolean;
  generateRaw(req: { system: string; prompt: string; jsonSchema: Record<string, unknown>; schemaName: string; maxTokens: number; effort?: string; workflow: string; fixtureInput?: unknown }): Promise<{ text: string; usage: AIUsage; model: string }>;
  generateText(req: TextRequest): Promise<{ text: string; usage: AIUsage; model: string }>;
  /** Optional provider-native web search (Anthropic web search tool). */
  webSearch?(query: string, maxResults: number): Promise<WebSearchHit[]>;
  test(): Promise<{ ok: boolean; message: string }>;
}
