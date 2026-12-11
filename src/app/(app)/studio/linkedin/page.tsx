import { requireUser } from "@/lib/auth";
import { getAIStatus } from "@/lib/ai/provider";
import { LinkedInStudio } from "@/components/linkedin/LinkedInStudio";

export default async function LinkedInPage() {
  const user = await requireUser();
  return <LinkedInStudio aiConfigured={getAIStatus(user.id).configured} />;
}
