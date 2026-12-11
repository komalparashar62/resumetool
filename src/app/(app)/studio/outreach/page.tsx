import { requireUser } from "@/lib/auth";
import { getAIStatus } from "@/lib/ai/provider";
import { listApprovedEvidenceOptions, listJobOptions } from "@/lib/services/outreach/jobContext";
import { OutreachLibrary } from "@/components/outreach/OutreachViews";

export default async function StudioOutreachPage() {
  const user = await requireUser();
  return <OutreachLibrary jobs={listJobOptions(user.id)} evidence={listApprovedEvidenceOptions(user.id)} aiConfigured={getAIStatus(user.id).configured} />;
}
