import { requireUser } from "@/lib/auth";
import { getAIStatus } from "@/lib/ai/provider";
import { listJobOptions } from "@/lib/services/outreach/jobContext";
import { PracticeStudio } from "@/components/mock/PracticeStudio";

export default async function PracticePage() {
  const user = await requireUser();
  return <PracticeStudio jobs={listJobOptions(user.id)} aiConfigured={getAIStatus(user.id).configured} />;
}
