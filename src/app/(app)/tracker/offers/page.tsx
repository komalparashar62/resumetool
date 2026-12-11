import { requireUser } from "@/lib/auth";
import { OffersClient } from "@/components/tracker/OffersClient";

export default async function TrackerOffersPage({ searchParams }: { searchParams: Promise<{ jobId?: string }> }) {
  await requireUser();
  const { jobId } = await searchParams;
  return <OffersClient initialJobId={typeof jobId === "string" ? jobId : null} />;
}
