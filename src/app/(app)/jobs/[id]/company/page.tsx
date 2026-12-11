import { requireUser } from "@/lib/auth";
import { CompanyBrief } from "@/components/research/CompanyBrief";

export default async function JobCompanyPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  return <CompanyBrief jobId={id} />;
}
