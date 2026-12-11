import { requireUser } from "@/lib/auth";
import { JdAnalysis } from "@/components/jobs/JdAnalysis";

export default async function JdAnalysisPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  return <JdAnalysis jobId={id} />;
}
