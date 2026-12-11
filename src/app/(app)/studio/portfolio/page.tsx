import { requireUser } from "@/lib/auth";
import { getAIStatus } from "@/lib/ai/provider";
import { PortfolioStudio } from "@/components/portfolio/PortfolioStudio";

export default async function PortfolioPage() {
  const user = await requireUser();
  return <PortfolioStudio aiConfigured={getAIStatus(user.id).configured} />;
}
