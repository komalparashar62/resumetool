import { route, body } from "@/lib/api";
import { deleteScenario, getScenarioWithComparison, updateScenario } from "@/lib/services/offers";
import { ScenarioPatchBody } from "@/lib/services/tracker/schemas";

export const GET = route<{ id: string }>(async ({ user, params }) => getScenarioWithComparison(user.id, params.id));

export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, ScenarioPatchBody);
  return updateScenario(user.id, params.id, input);
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => deleteScenario(user.id, params.id));
