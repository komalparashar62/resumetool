import "server-only";
import type { AIProvider } from "./types";
import { fixtureHandlers } from "./fixtures";
import { AppError } from "../errors";

/** True only in automated test runs that explicitly opt in. Never enabled in normal use. */
export function fixtureAIEnabled(): boolean {
  return process.env.CAREEROS_FIXTURE_AI === "1" && (process.env.NODE_ENV === "test" || process.env.CAREEROS_E2E === "1");
}

export function createFixtureProvider(): AIProvider {
  return {
    id: "fixture",
    model: "test-fixture",
    isFixture: true,
    async generateRaw({ workflow, fixtureInput }) {
      const h = fixtureHandlers[workflow];
      if (!h) throw new AppError("fixture_missing", `No test fixture registered for workflow "${workflow}"`, 500);
      return { text: JSON.stringify(h(fixtureInput)), usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 }, model: "test-fixture" };
    },
    async generateText({ workflow, fixtureInput }) {
      const h = fixtureHandlers[workflow];
      if (!h) throw new AppError("fixture_missing", `No test fixture registered for workflow "${workflow}"`, 500);
      const out = h(fixtureInput);
      return { text: typeof out === "string" ? out : JSON.stringify(out), usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 }, model: "test-fixture" };
    },
    async test() {
      return { ok: true, message: "Test fixture provider (not a real AI provider)" };
    },
  };
}
