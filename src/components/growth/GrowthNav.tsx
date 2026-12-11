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
    <nav aria-label="Growth sections" className="tab-row mb-6 gap-x-1">
      {LINKS.map((l) => {
        const active = path === l.href || path.startsWith(l.href + "/");
        return (
          <Link key={l.href} href={l.href} aria-current={active ? "page" : undefined} className={cx("-mb-px border-b-2 px-2.5 py-2 text-[13px] transition-colors", active ? "border-indigo-600 font-medium text-slate-900" : "border-transparent text-slate-500 hover:text-slate-900")}>
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
