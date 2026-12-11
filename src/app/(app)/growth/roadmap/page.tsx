import { requireUser } from "@/lib/auth";
import { Roadmap } from "@/components/growth/Roadmap";

export default async function Page() {
  await requireUser();
  return <Roadmap />;
}
