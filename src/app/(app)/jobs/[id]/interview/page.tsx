import { requireUser } from "@/lib/auth";
import { InterviewPrep } from "@/components/interview/InterviewPrep";

export default async function JobInterviewPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  return <InterviewPrep jobId={id} />;
}
