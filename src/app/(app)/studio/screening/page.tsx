import { requireUser } from "@/lib/auth";
import { getAIStatus } from "@/lib/ai/provider";
import { listApprovedEvidenceOptions, listJobOptions } from "@/lib/services/outreach/jobContext";
import { ScreeningStudio } from "@/components/screening/ScreeningStudio";

export default async function ScreeningPage() {
  const user = await requireUser();
  return <ScreeningStudio jobs={listJobOptions(user.id)} evidence={listApprovedEvidenceOptions(user.id)} aiConfigured={getAIStatus(user.id).configured} />;
}
