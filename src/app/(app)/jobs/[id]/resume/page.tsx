import { requireUser } from "@/lib/auth";
import { ResumeWorkspace } from "@/components/resume/ResumeWorkspace";

export default async function JobResumePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ v?: string }> }) {
  await requireUser();
  const { id } = await params;
  const { v } = await searchParams;
  return <ResumeWorkspace jobId={id} initialVersionId={v ?? null} />;
}
