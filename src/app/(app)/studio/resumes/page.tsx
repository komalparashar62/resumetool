import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { ResumeLibrary } from "@/components/resume/ResumeLibrary";

export default async function ResumeLibraryPage() {
  await requireUser();
  return (
    <div>
      <PageHeader title="Resume library" description="Every resume version — tailored to jobs or general base resumes — with validation status and exported files. Submitted versions stay retrievable with their exact files and rule versions." />
      <ResumeLibrary />
    </div>
  );
}
