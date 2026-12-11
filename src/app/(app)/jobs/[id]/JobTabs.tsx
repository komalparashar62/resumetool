"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "@/components/ui";

const TABS = [
  { seg: "", label: "Overview" },
  { seg: "analysis", label: "JD Analysis" },
  { seg: "resume", label: "Resume" },
  { seg: "company", label: "Company" },
  { seg: "interview", label: "Interview Prep" },
  { seg: "application", label: "Application" },
  { seg: "outreach", label: "Outreach" },
];

export function JobTabs({ jobId }: { jobId: string }) {
  const path = usePathname();
  return (
    <nav aria-label="Job workspace" className="mb-6 flex flex-wrap gap-x-1 border-b border-slate-200">
      {TABS.map((t) => {
        const href = `/jobs/${jobId}${t.seg ? "/" + t.seg : ""}`;
        const active = t.seg ? path.startsWith(href) : path === href;
        return (
          <Link key={t.seg} href={href} aria-current={active ? "page" : undefined} className={cx("-mb-px border-b-2 px-2.5 py-2 text-[13px] transition-colors", active ? "border-indigo-600 font-medium text-slate-900" : "border-transparent text-slate-500 hover:text-slate-900")}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
