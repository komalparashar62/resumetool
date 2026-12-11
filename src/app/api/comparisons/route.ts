import { route, body } from "@/lib/api";
import { ScenarioInput, createScenario, listScenarios } from "@/lib/services/countries";

export const GET = route(async ({ user }) => ({ scenarios: listScenarios(user.id) }));

export const POST = route(async ({ user, req }) => {
  const input = await body(req, ScenarioInput);
  return { scenario: createScenario(user.id, input) };
});
