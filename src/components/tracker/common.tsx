"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo } from "react";
import { cx, Select } from "@/components/ui";

/** Browser's IANA time zone (falls back to UTC). */
export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function TimeZoneSelect({ id, value, onChange, required }: { id?: string; value: string; onChange: (tz: string) => void; required?: boolean }) {
  const zones = useMemo(() => {
    let list: string[] = [];
    try {
      list = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
    } catch {
      list = [];
    }
    const set = new Set(list);
    set.add("UTC");
    if (value) set.add(value);
    return [...set].sort();
  }, [value]);
  return <Select id={id} value={value} required={required} onChange={(e) => onChange(e.target.value)} options={zones.map((z) => ({ value: z, label: z }))} />;
}

const NAV = [
  { href: "/tracker", label: "Pipeline" },
  { href: "/tracker/analytics", label: "Analytics" },
  { href: "/tracker/offers", label: "Offers" },
];

export function TrackerNav() {
  const path = usePathname();
  return (
    <nav aria-label="Application tracker" className="mb-6 flex flex-wrap gap-x-1 border-b border-slate-200">
      {NAV.map((n) => {
        const active = n.href === "/tracker" ? path === "/tracker" : path.startsWith(n.href);
        return (
          <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined} className={cx("-mb-px border-b-2 px-2.5 py-2 text-[13px] transition-colors", active ? "border-indigo-600 font-medium text-slate-900" : "border-transparent text-slate-500 hover:text-slate-900")}>
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function money(v: number | null | undefined, currency?: string | null): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "Unknown";
  try {
    return currency ? new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(v) : new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(v);
  } catch {
    return `${Math.round(v).toLocaleString()} ${currency ?? ""}`.trim();
  }
}

export function numOrNull(s: string): number | null {
  if (s.trim() === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
