import { requireUser } from "@/lib/auth";
import { PipelineClient } from "@/components/tracker/PipelineClient";

export default async function TrackerPage() {
  await requireUser();
  return <PipelineClient />;
}
