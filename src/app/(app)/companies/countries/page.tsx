import { requireUser } from "@/lib/auth";
import { ButtonLink, PageHeader } from "@/components/ui";
import { CountryWorkspace } from "@/components/countries/CountryWorkspace";

export default async function CountriesPage() {
  await requireUser();
  return (
    <div>
      <PageHeader
        title="Country comparison"
        description="Research target countries from dated sources and compare gross pay, estimated net (from your own tax assumption), expenses and remainder side by side. Manual values and stale exchange rates are always labelled."
        actions={<ButtonLink href="/companies">Company Intelligence</ButtonLink>}
      />
      <CountryWorkspace />
    </div>
  );
}
