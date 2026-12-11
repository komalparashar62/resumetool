import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { TemplatesView } from "@/components/resume/TemplatesView";

export default async function TemplatesPage() {
  await requireUser();
  return (
    <div>
      <PageHeader title="Templates & country rules" description="The ATS template and the versioned country profiles it uses. Profiles are initial assumptions until you review them." />
      <TemplatesView />
    </div>
  );
}
