import { requireUser } from "@/lib/auth";
import { getAIStatus } from "@/lib/ai/provider";
import { listJobOptions } from "@/lib/services/outreach/jobContext";
import { FeedbackStudio } from "@/components/feedback/FeedbackStudio";

export default async function FeedbackPage({ searchParams }: { searchParams: Promise<{ jobId?: string }> }) {
  const user = await requireUser();
  const { jobId } = await searchParams;
  const jobs = listJobOptions(user.id);
  const initial = jobId && jobs.some((j) => j.id === jobId) ? jobId : null;
  return <FeedbackStudio jobs={jobs} initialJobId={initial} aiConfigured={getAIStatus(user.id).configured} />;
}
