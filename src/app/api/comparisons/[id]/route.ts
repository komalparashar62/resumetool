import { route, body, query } from "@/lib/api";
import { ScenarioInput, deleteScenario, scenarioView, updateScenario } from "@/lib/services/countries";

/** Scenario with computed comparison rows (refreshFx=1 refreshes reference exchange rates). */
export const GET = route<{ id: string }>(async ({ user, params, req }) => scenarioView(user.id, params.id, { refreshFx: query(req).get("refreshFx") === "1" }));

export const PUT = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, ScenarioInput);
  updateScenario(user.id, params.id, input);
  return scenarioView(user.id, params.id);
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  deleteScenario(user.id, params.id);
  return { ok: true };
});
