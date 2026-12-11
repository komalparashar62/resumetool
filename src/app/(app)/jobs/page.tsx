import { requireUser } from "@/lib/auth";
import { JobsList } from "@/components/jobs/JobsList";

export default async function JobsPage() {
  await requireUser();
  return <JobsList />;
}
