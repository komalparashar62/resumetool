import { requireUser } from "@/lib/auth";
import { JobOverview } from "@/components/jobs/JobOverview";

export default async function JobOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  return <JobOverview jobId={id} />;
}
