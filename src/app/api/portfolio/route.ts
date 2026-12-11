import { route, body, z } from "@/lib/api";
import { generatePortfolio, listPortfolio, portfolioOptions } from "@/lib/services/portfolio";
import { PORTFOLIO_TYPES } from "@/lib/portfolio/sections";

export const GET = route(async ({ user }) => ({ items: listPortfolio(user.id), ...portfolioOptions(user.id) }));

const Gen = z.object({
  projectIds: z.array(z.string()).min(1).max(10),
  type: z.enum(PORTFOLIO_TYPES),
  mode: z.enum(["ai", "manual"]).default("ai"),
  audience: z.string().max(500).nullable().optional(),
});

/** Generate (AI) or build (manual, from approved project fields) a portfolio piece. */
export const POST = route(async ({ user, req }) => {
  const input = await body(req, Gen);
  return generatePortfolio(user.id, input);
});
