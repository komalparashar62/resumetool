import { Briefcase, Building2, Compass, FileText, House, MessagesSquare, Settings, Sprout, SquareKanban, UserRound, type LucideIcon } from "lucide-react";

/**
 * The app's sections. Each has one colour, used for its menu icon and its page header,
 * so a glance at the colour tells you where you are. Kept free of UI imports to avoid cycles.
 */
export type SectionTone = "indigo" | "sky" | "violet" | "amber" | "rose" | "teal" | "emerald" | "lime" | "orange" | "slate";

export interface AppSection {
  href: string;
  label: string;
  icon: LucideIcon;
  tone: SectionTone;
}

export const SECTION_GROUPS: { label: string | null; items: AppSection[] }[] = [
  {
    label: null,
    items: [
      { href: "/", label: "Home", icon: House, tone: "indigo" },
      { href: "/jobs", label: "Jobs", icon: Briefcase, tone: "sky" },
      { href: "/tracker", label: "Applications", icon: SquareKanban, tone: "violet" },
    ],
  },
  {
    label: "Prepare",
    items: [
      { href: "/studio", label: "Resumes & writing", icon: FileText, tone: "amber" },
      { href: "/interviews", label: "Interviews", icon: MessagesSquare, tone: "rose" },
      { href: "/companies", label: "Companies", icon: Building2, tone: "teal" },
    ],
  },
  {
    label: "Explore",
    items: [
      { href: "/discover", label: "Find jobs", icon: Compass, tone: "emerald" },
      { href: "/growth", label: "Growth", icon: Sprout, tone: "lime" },
    ],
  },
  {
    label: "You",
    items: [
      { href: "/profile", label: "Career profile", icon: UserRound, tone: "orange" },
      { href: "/settings", label: "Settings", icon: Settings, tone: "slate" },
    ],
  },
];

export const SECTIONS = SECTION_GROUPS.flatMap((g) => g.items);

/** Full class strings (Tailwind needs them literally) for the small coloured icon tiles. */
export const TONE_TILE: Record<SectionTone, string> = {
  indigo: "bg-indigo-100 text-indigo-600",
  sky: "bg-sky-100 text-sky-600",
  violet: "bg-violet-100 text-violet-600",
  amber: "bg-amber-100 text-amber-700",
  rose: "bg-rose-100 text-rose-600",
  teal: "bg-teal-100 text-teal-700",
  emerald: "bg-emerald-100 text-emerald-700",
  lime: "bg-lime-100 text-lime-700",
  orange: "bg-orange-100 text-orange-600",
  slate: "bg-slate-200 text-slate-600",
};

export function sectionFor(path: string): AppSection | null {
  if (path === "/") return SECTIONS[0];
  return SECTIONS.find((s) => s.href !== "/" && (path === s.href || path.startsWith(s.href + "/"))) ?? null;
}
