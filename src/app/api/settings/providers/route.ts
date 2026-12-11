import { route, body, z } from "@/lib/api";
import { listConnections, providerStatus, saveConnection, PROVIDER_CATALOG } from "@/lib/services/admin/providers";

export const GET = route(async ({ user }) => ({ connections: listConnections(user.id), status: providerStatus(user.id), catalog: PROVIDER_CATALOG }));

const Save = z.object({
  provider: z.enum(["anthropic", "openai", "groq", "tavily", "brave", "anthropic_web_search"]),
  apiKey: z.string().max(500).nullable().optional(),
  model: z.string().max(100).nullable().optional(),
  baseUrl: z.string().url().nullable().optional(),
  active: z.boolean().optional(),
  useFallbacks: z.boolean().optional(),
  consent: z.boolean(),
});
export const POST = route(async ({ user, req }) => {
  const input = await body(req, Save);
  return { connection: saveConnection(user.id, input), status: providerStatus(user.id) };
});
