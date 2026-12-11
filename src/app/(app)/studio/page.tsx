import { requireUser } from "@/lib/auth";
import { HubPage } from "@/components/shell/HubPage";

export default async function StudioPage() {
  await requireUser();
  return (
    <HubPage
      title="Application Studio"
      description="Resumes, country templates, exports, outreach, LinkedIn drafts, screening answers and portfolio pieces. Everything is generated from approved evidence and stays editable."
      links={[
        { href: "/studio/resumes", title: "Resume library", description: "All resume versions, exports, validation status and comparisons." },
        { href: "/studio/templates", title: "Templates & country rules", description: "ATS template and versioned country profiles (page size, spelling, date format, personal data)." },
        { href: "/studio/outreach", title: "Outreach", description: "Cover letters, recruiter emails, referral and follow-up drafts with history." },
        { href: "/studio/linkedin", title: "LinkedIn optimiser", description: "Headline, About and experience drafts grounded in evidence. Nothing is posted." },
        { href: "/studio/screening", title: "Screening answers", description: "Reusable answer library and copyable field values for application forms." },
        { href: "/studio/portfolio", title: "Portfolio studio", description: "Case studies, one-pagers and presentation outlines with confidentiality review." },
      ]}
    />
  );
}
