import { requireUser } from "@/lib/auth";
import { ApplicationWorkspace } from "@/components/tracker/ApplicationWorkspace";

/** Job workspace → Application tab (the job layout renders the h1 and ownership check). */
export default async function JobApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  return <ApplicationWorkspace jobId={id} />;
}
