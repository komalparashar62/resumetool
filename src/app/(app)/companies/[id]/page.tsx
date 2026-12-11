import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { findOwned } from "@/lib/services/ownership";
import { schema } from "@/lib/db";
import { ButtonLink, PageHeader } from "@/components/ui";
import { CompanyBrief } from "@/components/research/CompanyBrief";

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const company = findOwned(schema.companies, id, user.id);
  if (!company) notFound();
  return (
    <div>
      <PageHeader title={company.name} description="Company brief with sources, unknowns and previous snapshots." actions={<ButtonLink href="/companies">All companies</ButtonLink>} />
      <CompanyBrief companyId={company.id} />
    </div>
  );
}
