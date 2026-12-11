"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "@/components/ui";

const LINKS = [
  { href: "/growth/gaps", label: "Skill gaps" },
  { href: "/growth/learning", label: "Learning plan" },
  { href: "/growth/roadmap", label: "Roadmap" },
  { href: "/growth/assistant", label: "Assistant" },
];

export function GrowthNav() {
  const path = usePathname();
  return (
    <nav aria-label="Career Growth sections" className="mb-4 flex flex-wrap gap-1 border-b border-slate-200">
      {LINKS.map((l) => {
        const active = path === l.href || path.startsWith(l.href + "/");
        return (
          <Link key={l.href} href={l.href} aria-current={active ? "page" : undefined} className={cx("-mb-px border-b-2 px-3 py-2 text-sm", active ? "border-indigo-600 font-medium text-indigo-700" : "border-transparent text-slate-600 hover:text-slate-900")}>
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
