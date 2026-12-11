"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "@/components/ui";

export const NAV = [
  { href: "/", label: "Home" },
  { href: "/profile", label: "Career Profile" },
  { href: "/discover", label: "Discover" },
  { href: "/jobs", label: "Job Intelligence" },
  { href: "/studio", label: "Application Studio" },
  { href: "/companies", label: "Company Intelligence" },
  { href: "/interviews", label: "Interview Studio" },
  { href: "/growth", label: "Career Growth" },
  { href: "/tracker", label: "Application Tracker" },
  { href: "/settings", label: "Settings" },
];

export function Sidebar({ userName }: { userName: string }) {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex h-full flex-col gap-1 p-3">
      <Link href="/" className="mb-3 px-2 text-lg font-semibold text-indigo-700">
        CareerOS
      </Link>
      <ul className="flex flex-col gap-0.5">
        {NAV.map((n) => {
          const active = n.href === "/" ? path === "/" : path === n.href || path.startsWith(n.href + "/");
          return (
            <li key={n.href}>
              <Link href={n.href} aria-current={active ? "page" : undefined} className={cx("block rounded-md px-2 py-1.5 text-sm", active ? "bg-indigo-50 font-medium text-indigo-800" : "text-slate-700 hover:bg-slate-100")}>
                {n.label}
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="mt-auto border-t border-slate-200 pt-3 text-xs text-slate-500">
        <p className="truncate px-2" title={userName}>
          Signed in as {userName}
        </p>
        <button
          type="button"
          className="mt-1 rounded px-2 py-1 text-slate-600 hover:bg-slate-100"
          onClick={async () => {
            await fetch("/api/auth/logout", { method: "POST" });
            // Full reload discards all client state after sign-out.
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination
            window.location.href = "/login";
          }}
        >
          Sign out
        </button>
      </div>
    </nav>
  );
}
