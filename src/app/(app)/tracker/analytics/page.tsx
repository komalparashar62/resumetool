import { requireUser } from "@/lib/auth";
import { AnalyticsClient } from "@/components/tracker/AnalyticsClient";

export default async function TrackerAnalyticsPage() {
  await requireUser();
  return <AnalyticsClient />;
}
