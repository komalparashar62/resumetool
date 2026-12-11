"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { cx } from "@/components/ui";
import { SECTIONS, SECTION_GROUPS, TONE_TILE } from "./sections";

export const NAV_GROUPS = SECTION_GROUPS;
export const NAV = SECTIONS;

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export function Sidebar({ userName }: { userName: string }) {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex h-full flex-col px-3 py-4">
      <Link href="/" className="mb-5 flex items-center gap-2 px-2">
        <span aria-hidden className="grid h-6 w-6 place-items-center rounded-md bg-indigo-600 text-[11px] font-semibold text-white">
          C
        </span>
        <span className="text-[15px] font-semibold tracking-tight text-slate-900">CareerOS</span>
      </Link>
      <div className="flex flex-col gap-5">
        {NAV_GROUPS.map((g, gi) => (
          <div key={g.label ?? gi}>
            {g.label && <p className="mb-1 px-2 text-[11.5px] font-medium text-slate-400">{g.label}</p>}
            <ul className="flex flex-col gap-px">
              {g.items.map((n) => {
                const active = n.href === "/" ? path === "/" : path === n.href || path.startsWith(n.href + "/");
                const Icon = n.icon;
                return (
                  <li key={n.href}>
                    <Link
                      href={n.href}
                      aria-current={active ? "page" : undefined}
                      className={cx(
                        "group flex h-8 items-center gap-2.5 rounded-md px-1.5 text-[13px] transition-colors",
                        active ? "bg-white font-medium text-slate-900 shadow-[0_0_0_1px_var(--color-slate-200)]" : "text-slate-600 hover:bg-white/70 hover:text-slate-900",
                      )}
                    >
                      <span aria-hidden className={cx("grid h-[22px] w-[22px] shrink-0 place-items-center rounded-md transition-opacity", TONE_TILE[n.tone], !active && "opacity-80 group-hover:opacity-100")}>
                        <Icon size={13} strokeWidth={2} />
                      </span>
                      {n.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      <div className="mt-auto flex items-center gap-2 border-t border-slate-200 px-1 pt-3">
        <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-orange-100 text-[11px] font-semibold text-orange-700">
          {initials(userName)}
        </span>
        <p className="min-w-0 flex-1 truncate text-[13px] text-slate-700" title={`Signed in as ${userName}`}>
          <span className="sr-only">Signed in as </span>
          {userName}
        </p>
        <button
          type="button"
          aria-label="Sign out"
          title="Sign out"
          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
          onClick={async () => {
            await fetch("/api/auth/logout", { method: "POST" });
            // Full reload discards all client state after sign-out.
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination
            window.location.href = "/login";
          }}
        >
          <LogOut size={15} aria-hidden />
        </button>
      </div>
    </nav>
  );
}
