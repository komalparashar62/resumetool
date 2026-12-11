import { requireUser } from "@/lib/auth";
import { DiscoverWorkspace } from "@/components/discover/DiscoverWorkspace";

export default async function DiscoverPage() {
  await requireUser();
  return <DiscoverWorkspace />;
}
