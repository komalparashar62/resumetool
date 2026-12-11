import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { PageHeader, Section } from "@/components/ui";
import { CompaniesList } from "@/components/research/CompaniesList";

export default async function CompaniesPage() {
  await requireUser();
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Company Intelligence" description="Saved, source-backed company research, international comparison and product teardowns." />
      <ul className="grid gap-3 sm:grid-cols-2">
        <li>
          <Link href="/companies/countries" className="block h-full rounded-lg border border-slate-200 bg-white p-4 hover:border-indigo-300 hover:bg-indigo-50/40">
            <span className="text-sm font-semibold text-slate-900">Country comparison</span>
            <span className="mt-1 block text-sm text-slate-600">Research target countries and compare compensation, estimated net and expenses with editable assumptions.</span>
          </Link>
        </li>
        <li>
          <Link href="/companies/teardowns" className="block h-full rounded-lg border border-slate-200 bg-white p-4 hover:border-indigo-300 hover:bg-indigo-50/40">
            <span className="text-sm font-semibold text-slate-900">Product teardowns</span>
            <span className="mt-1 block text-sm text-slate-600">Job-scoped teardowns that separate sourced observations from hypotheses. Export to Markdown or text.</span>
          </Link>
        </li>
      </ul>
      <Section title="Saved research">
        <CompaniesList />
      </Section>
    </div>
  );
}
