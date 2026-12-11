import { requireUser } from "@/lib/auth";
import { CareerChat } from "@/components/chat/CareerChat";

export default async function AssistantPage() {
  await requireUser();
  return <CareerChat />;
}
