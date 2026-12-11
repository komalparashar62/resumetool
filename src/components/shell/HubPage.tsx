import Link from "next/link";
import { PageHeader } from "@/components/ui";

export function HubPage({ title, description, links }: { title: string; description: string; links: { href: string; title: string; description: string }[] }) {
  return (
    <div>
      <PageHeader title={title} description={description} />
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {links.map((l) => (
          <li key={l.href}>
            <Link href={l.href} className="block h-full rounded-lg border border-slate-200 bg-white p-4 hover:border-indigo-300 hover:bg-indigo-50/40">
              <span className="text-sm font-semibold text-slate-900">{l.title}</span>
              <span className="mt-1 block text-sm text-slate-600">{l.description}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
