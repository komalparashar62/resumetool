import { route, body } from "@/lib/api";
import { createScenario, DEFAULT_FACTORS, listScenarios } from "@/lib/services/offers";
import { ScenarioCreateBody } from "@/lib/services/tracker/schemas";

export const GET = route(async ({ user }) => ({ scenarios: listScenarios(user.id), defaultFactors: DEFAULT_FACTORS }));

export const POST = route(async ({ user, req }) => {
  const input = await body(req, ScenarioCreateBody);
  return createScenario(user.id, input);
});
