"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { cx } from "@/components/ui";
import { Sidebar } from "./Sidebar";
import { TONE_TILE, sectionFor } from "./sections";

/** Phone-sized screens: a slim top bar with the current section, and the full menu in a side panel. */
export function MobileNav({ userName }: { userName: string }) {
  const [open, setOpen] = useState(false);
  const path = usePathname() ?? "/";
  const section = sectionFor(path);
  const Icon = section?.icon;
  const panelRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Close after navigating.
  useEffect(() => {
    setOpen(false);
  }, [path]);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLElement>("a, button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const button = buttonRef.current;
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
      button?.focus();
    };
  }, [open]);

  return (
    <div className="md:hidden">
      <header className="sticky top-0 z-30 flex h-12 items-center gap-2 border-b border-slate-200 bg-white/90 px-3 backdrop-blur">
        <button
          ref={buttonRef}
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          aria-controls="mobile-menu"
          aria-label="Open menu"
          className="grid h-9 w-9 place-items-center rounded-md text-slate-700 hover:bg-slate-100"
        >
          <Menu size={20} aria-hidden />
        </button>
        <Link href="/" className="flex items-center gap-2">
          <span aria-hidden className="grid h-6 w-6 place-items-center rounded-md bg-indigo-600 text-[11px] font-semibold text-white">
            C
          </span>
          <span className="text-[15px] font-semibold tracking-tight text-slate-900">CareerOS</span>
        </Link>
        {section && Icon && path !== "/" && (
          <span className="ml-auto flex min-w-0 items-center gap-1.5 text-[13px] text-slate-600">
            <span aria-hidden className={cx("grid h-5 w-5 shrink-0 place-items-center rounded", TONE_TILE[section.tone])}>
              <Icon size={12} strokeWidth={2} />
            </span>
            <span className="truncate">{section.label}</span>
          </span>
        )}
      </header>
      {open && (
        <div className="fixed inset-0 z-40">
          <button type="button" aria-label="Close menu" tabIndex={-1} className="absolute inset-0 bg-slate-900/30" onClick={() => setOpen(false)} />
          <div id="mobile-menu" ref={panelRef} role="dialog" aria-modal="true" aria-label="Menu" className="mobile-menu-panel absolute inset-y-0 left-0 flex w-[min(288px,85vw)] flex-col bg-[#f1f2f9] shadow-xl">
            <button type="button" onClick={() => setOpen(false)} aria-label="Close menu" className="absolute right-2 top-3 z-10 grid h-8 w-8 place-items-center rounded-md text-slate-500 hover:bg-white hover:text-slate-900">
              <X size={18} aria-hidden />
            </button>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <Sidebar userName={userName} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
