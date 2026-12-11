"use client";
/**
 * CareerOS shared UI kit. Accessible, neutral, compact. Use these instead of ad-hoc markup.
 * Status is always conveyed with text (not colour alone).
 */
import React, { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Info, X } from "lucide-react";
import { TONE_TILE, sectionFor } from "@/components/shell/sections";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

// ── Buttons ──────────────────────────────────────────────────────────────
type BtnVariant = "primary" | "secondary" | "ghost" | "danger";
const btnBase = "inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-[13px] font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed";
const btnVariants: Record<BtnVariant, string> = {
  primary: "bg-indigo-600 px-3 text-white hover:bg-indigo-700",
  secondary: "border border-slate-200 bg-white px-3 text-slate-800 hover:border-slate-300 hover:bg-slate-50",
  ghost: "px-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900",
  danger: "bg-red-600 px-3 text-white hover:bg-red-700",
};

export function Button({ variant = "secondary", loading, className, children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; loading?: boolean }) {
  return (
    <button type="button" className={cx(btnBase, btnVariants[variant], className)} disabled={loading || rest.disabled} aria-busy={loading || undefined} {...rest}>
      {loading && <Spinner />}
      {children}
    </button>
  );
}

export function ButtonLink({ href, variant = "secondary", className, children }: { href: string; variant?: BtnVariant; className?: string; children: React.ReactNode }) {
  return (
    <Link href={href} className={cx(btnBase, btnVariants[variant], className)}>
      {children}
    </Link>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span aria-hidden className={cx("inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent", className)} />;
}

// ── Form fields ──────────────────────────────────────────────────────────
export function Field({ label, hint, error, children, required, className }: { label: string; hint?: React.ReactNode; error?: string | null; children: (id: string) => React.ReactNode; required?: boolean; className?: string }) {
  const id = useId();
  return (
    <div className={cx("flex flex-col gap-1", className)}>
      <label htmlFor={id} className="text-[13px] font-medium text-slate-700">
        {label}
        {required && <span className="text-red-600" aria-hidden> *</span>}
      </label>
      {children(id)}
      {hint && !error && <p className="text-xs text-slate-500">{hint}</p>}
      {error && (
        <p className="text-xs text-red-700" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

const inputCls = "w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 hover:border-slate-300 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100";
export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cx(inputCls, className)} {...rest} />;
});
export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cx(inputCls, "min-h-[80px]", className)} {...rest} />;
});
export function Select({ className, options, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string }[] }) {
  return (
    <select className={cx(inputCls, className)} {...rest}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
export function Checkbox({ label, checked, onChange, disabled }: { label: React.ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="inline-flex items-center gap-2 text-sm text-slate-700">
      <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** Comma-separated list input bound to string[]. */
export function TagInput({ value, onChange, placeholder, id }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string; id?: string }) {
  const [text, setText] = useState(value.join(", "));
  useEffect(() => setText(value.join(", ")), [value.join("|")]);
  return (
    <Input
      id={id}
      value={text}
      placeholder={placeholder ?? "Comma-separated"}
      onChange={(e) => setText(e.target.value)}
      onBlur={() =>
        onChange(
          text
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        )
      }
    />
  );
}

// ── Layout ───────────────────────────────────────────────────────────────
export function PageHeader({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  const section = sectionFor(usePathname() ?? "/");
  const Icon = section?.icon;
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        {section && Icon && (
          <span aria-hidden className={cx("mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg", TONE_TILE[section.tone])}>
            <Icon size={18} strokeWidth={1.9} />
          </span>
        )}
        <div className="min-w-0">
          <h1 className="text-[22px] font-semibold tracking-tight text-slate-900">{title}</h1>
          {description && <p className="mt-1 max-w-2xl text-[13px] text-slate-500">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Section({ title, description, info, actions, children, className }: { title?: string; description?: React.ReactNode; info?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cx("rounded-lg border border-slate-200 bg-white p-5", className)}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div>
            {title && (
              <h2 className="flex items-center gap-1.5 text-[15px] font-semibold text-slate-900">
                {title}
                {info && <InfoTip label={`About ${title}`}>{info}</InfoTip>}
              </h2>
            )}
            {description && <p className="mt-0.5 max-w-2xl text-[13px] text-slate-500">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

// ── Tabs (ARIA tabs pattern with arrow-key navigation) ─────────────────
export function Tabs({ tabs, active, onChange, label }: { tabs: { id: string; label: string; count?: number }[]; active: string; onChange: (id: string) => void; label: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: React.KeyboardEvent, i: number) => {
    let n = i;
    if (e.key === "ArrowRight") n = (i + 1) % tabs.length;
    else if (e.key === "ArrowLeft") n = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") n = 0;
    else if (e.key === "End") n = tabs.length - 1;
    else return;
    e.preventDefault();
    onChange(tabs[n].id);
    refs.current[n]?.focus();
  };
  return (
    <div role="tablist" aria-label={label} className="mb-5 flex flex-wrap gap-x-1 border-b border-slate-200">
      {tabs.map((t, i) => (
        <button
          key={t.id}
          ref={(el) => {
            refs.current[i] = el;
          }}
          role="tab"
          type="button"
          id={`tab-${t.id}`}
          aria-selected={active === t.id}
          aria-controls={`panel-${t.id}`}
          tabIndex={active === t.id ? 0 : -1}
          onClick={() => onChange(t.id)}
          onKeyDown={(e) => onKey(e, i)}
          className={cx("-mb-px border-b-2 px-2.5 py-2 text-[13px] transition-colors", active === t.id ? "border-indigo-600 font-medium text-slate-900" : "border-transparent text-slate-500 hover:text-slate-900")}
        >
          {t.label}
          {typeof t.count === "number" && <span className="tabular ml-1.5 rounded bg-slate-100 px-1 text-[11px] text-slate-500">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}
export function TabPanel({ id, active, children }: { id: string; active: string; children: React.ReactNode }) {
  if (id !== active) return null;
  return (
    <div role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`}>
      {children}
    </div>
  );
}

// ── Dialog (native <dialog>) ─────────────────────────────────────────────
export function Dialog({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    // m-auto restores the browser's centering of modal dialogs, which Tailwind's base styles (margin: 0) remove.
    <dialog ref={ref} onClose={onClose} className={cx("m-auto rounded-xl border border-slate-200 p-0 shadow-2xl shadow-slate-900/10 backdrop:bg-slate-900/30", wide ? "w-[min(960px,95vw)]" : "w-[min(560px,95vw)]")} aria-labelledby="dialog-title">
      {open && (
        <div className="flex max-h-[85vh] flex-col">
          <div className="flex items-center justify-between px-5 pb-2 pt-4">
            <h2 id="dialog-title" className="text-[15px] font-semibold text-slate-900">
              {title}
            </h2>
            <button type="button" onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close dialog">
              <X size={16} aria-hidden />
            </button>
          </div>
          <div className="overflow-y-auto px-5 py-3">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

/** Confirmation dialog for destructive/irreversible actions; shows impact text. */
export function ConfirmDialog({ open, onClose, onConfirm, title, impact, confirmLabel = "Confirm", danger, loading }: { open: boolean; onClose: () => void; onConfirm: () => void; title: string; impact: React.ReactNode; confirmLabel?: string; danger?: boolean; loading?: boolean }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant={danger ? "danger" : "primary"} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm text-slate-700">{impact}</div>
    </Dialog>
  );
}

// ── Badges & status ──────────────────────────────────────────────────────
type Tone = "neutral" | "green" | "amber" | "red" | "blue" | "violet";
/** Quiet status label: a coloured dot plus text (meaning never depends on colour alone). Red also colours the text. */
const toneChip: Record<Tone, string> = {
  neutral: "bg-slate-50 text-slate-700 ring-slate-200",
  green: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  blue: "bg-sky-50 text-sky-800 ring-sky-200",
  violet: "bg-violet-50 text-violet-800 ring-violet-200",
};

/** A company or person shown as a coloured initial tile; the colour is stable per name. */
const AVATAR_TONES = ["bg-sky-100 text-sky-700", "bg-violet-100 text-violet-700", "bg-amber-100 text-amber-800", "bg-rose-100 text-rose-700", "bg-teal-100 text-teal-700", "bg-emerald-100 text-emerald-700", "bg-orange-100 text-orange-700", "bg-indigo-100 text-indigo-700", "bg-lime-100 text-lime-800", "bg-fuchsia-100 text-fuchsia-700"];
export function avatarTone(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length];
}
export function Avatar({ name, size = 32, className }: { name: string | null | undefined; size?: number; className?: string }) {
  const n = (name ?? "").trim();
  const letter = n ? n.replace(/^the\s+/i, "")[0]!.toUpperCase() : "?";
  return (
    <span aria-hidden className={cx("grid shrink-0 place-items-center rounded-lg font-semibold", n ? avatarTone(n) : "bg-slate-100 text-slate-400", className)} style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}>
      {letter}
    </span>
  );
}

const toneDot: Record<Tone, string> = {
  neutral: "bg-slate-400",
  green: "bg-emerald-500",
  amber: "bg-amber-500",
  red: "bg-red-500",
  blue: "bg-sky-500",
  violet: "bg-violet-500",
};
export function Badge({ tone = "neutral", children, title }: { tone?: Tone; children: React.ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className={cx(
        "inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 text-[11.5px] font-medium ring-1 ring-inset",
        toneChip[tone],
      )}
    >
      <span aria-hidden className={cx("h-1.5 w-1.5 shrink-0 rounded-full", toneDot[tone])} />
      {children}
    </span>
  );
}

/** Small ⓘ that reveals an explanation on hover or keyboard focus, so long caveats don't crowd the screen. */
export function InfoTip({ children, label = "More information" }: { children: React.ReactNode; label?: string }) {
  const id = useId();
  return (
    <span className="group relative inline-flex align-middle">
      <button type="button" aria-label={label} aria-describedby={id} className="rounded text-slate-400 hover:text-slate-700 focus-visible:text-slate-700">
        <Info size={14} aria-hidden />
      </button>
      <span
        id={id}
        role="tooltip"
        className="pointer-events-none invisible absolute left-1/2 top-full z-40 mt-1.5 w-72 -translate-x-1/2 rounded-md bg-slate-900 px-3 py-2 text-xs font-normal leading-relaxed text-white opacity-0 shadow-lg transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
      >
        {children}
      </span>
    </span>
  );
}

const TASK_TONE: Record<string, Tone> = { not_started: "neutral", queued: "blue", running: "blue", succeeded: "green", partial: "amber", failed: "red", stale: "amber", cancelled: "neutral" };
const TASK_LABEL: Record<string, string> = { not_started: "Not started", queued: "Queued", running: "Running", succeeded: "Done", partial: "Partial", failed: "Failed", stale: "Stale", cancelled: "Cancelled" };
export function TaskStatusBadge({ status }: { status: string }) {
  return (
    <Badge tone={TASK_TONE[status] ?? "neutral"}>
      {status === "running" && <Spinner className="h-2.5 w-2.5" />}
      {TASK_LABEL[status] ?? status}
    </Badge>
  );
}

const APPROVAL_TONE: Record<string, Tone> = { draft: "amber", approved: "green", rejected: "red", archived: "neutral" };
export function ApprovalBadge({ status }: { status: string }) {
  return <Badge tone={APPROVAL_TONE[status] ?? "neutral"}>{status === "draft" ? "Draft — not used" : status === "approved" ? "Approved" : status === "rejected" ? "Rejected" : status}</Badge>;
}

export const JOB_STATUSES = ["saved", "analysed", "preparing", "ready", "applied", "screening", "interviewing", "offer", "rejected", "withdrawn", "accepted", "closed"] as const;
export const JOB_STATUS_LABEL: Record<string, string> = { saved: "Saved", analysed: "Analysed", preparing: "Preparing", ready: "Ready", applied: "Applied", screening: "Screening", interviewing: "Interviewing", offer: "Offer", rejected: "Rejected", withdrawn: "Withdrawn", accepted: "Accepted", closed: "Closed" };
const JOB_TONE: Record<string, Tone> = { saved: "neutral", analysed: "blue", preparing: "blue", ready: "violet", applied: "violet", screening: "amber", interviewing: "amber", offer: "green", accepted: "green", rejected: "red", withdrawn: "neutral", closed: "neutral" };
export function JobStatusBadge({ status }: { status: string }) {
  return <Badge tone={JOB_TONE[status] ?? "neutral"}>{JOB_STATUS_LABEL[status] ?? status}</Badge>;
}

export function StaleBadge({ stale }: { stale?: boolean | null }) {
  if (!stale) return null;
  return (
    <Badge tone="amber" title="Inputs changed since this was generated. Refresh explicitly when ready.">
      Stale — inputs changed
    </Badge>
  );
}

// ── States ───────────────────────────────────────────────────────────────
export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 p-4 text-sm text-slate-600" role="status" aria-live="polite">
      <Spinner /> {label}
    </div>
  );
}
export function EmptyState({ title, description, action }: { title: string; description?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-6 py-8 text-center">
      <p className="text-sm font-medium text-slate-800">{title}</p>
      {description && <p className="mx-auto mt-1 max-w-xl text-sm text-slate-600">{description}</p>}
      {action && <div className="mt-3 flex justify-center gap-2">{action}</div>}
    </div>
  );
}
export function ErrorState({ error, onRetry, title = "Something went wrong" }: { error: unknown; onRetry?: () => void; title?: string }) {
  const msg = error instanceof Error ? error.message : typeof error === "string" ? error : "Unknown error";
  const code = (error as any)?.code as string | undefined;
  return (
    <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
      <p className="font-medium">{title}</p>
      <p className="mt-0.5">{msg}</p>
      {code === "provider_not_configured" && (
        <p className="mt-1">
          <Link className="underline" href="/settings?tab=providers">
            Open provider settings
          </Link>
        </p>
      )}
      {onRetry && (
        <Button className="mt-2" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}
export function Notice({ tone = "blue", title, children }: { tone?: "blue" | "amber" | "red" | "green" | "neutral"; title?: string; children: React.ReactNode }) {
  const cls = { blue: "border-indigo-100 bg-indigo-50/60 text-indigo-950", amber: "border-amber-200/70 bg-amber-50/70 text-amber-950", red: "border-red-200 bg-red-50 text-red-900", green: "border-emerald-200/70 bg-emerald-50/70 text-emerald-950", neutral: "border-slate-200 bg-slate-50 text-slate-800" }[tone];
  return (
    <div className={cx("rounded-lg border px-3.5 py-3 text-[13px]", cls)} role={tone === "red" ? "alert" : "note"}>
      {title && <p className="font-medium">{title}</p>}
      <div className={title ? "mt-0.5" : ""}>{children}</div>
    </div>
  );
}

// ── Toast (polite live region) ───────────────────────────────────────────
type ToastMsg = { id: number; text: string; tone: "green" | "red" | "neutral" };
const listeners = new Set<(t: ToastMsg) => void>();
let toastId = 0;
export function toast(text: string, tone: ToastMsg["tone"] = "green") {
  const t = { id: ++toastId, text, tone };
  listeners.forEach((l) => l(t));
}
export function Toaster() {
  const [items, setItems] = useState<ToastMsg[]>([]);
  useEffect(() => {
    const l = (t: ToastMsg) => {
      setItems((s) => [...s, t]);
      setTimeout(() => setItems((s) => s.filter((x) => x.id !== t.id)), 5000);
    };
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2" aria-live="polite" role="status">
      {items.map((t) => (
        <div key={t.id} className={cx("rounded-md px-3 py-2 text-sm shadow-lg", t.tone === "red" ? "bg-red-700 text-white" : t.tone === "green" ? "bg-slate-900 text-white" : "bg-white text-slate-900 ring-1 ring-slate-200")}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

// ── Misc ─────────────────────────────────────────────────────────────────
export function KeyValue({ items }: { items: { label: string; value: React.ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
      {items.map((i) => (
        <React.Fragment key={i.label}>
          <dt className="text-slate-500">{i.label}</dt>
          <dd className="text-slate-900">{i.value ?? <span className="text-slate-400">Unknown</span>}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      variant="ghost"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? "Copied" : label}
    </Button>
  );
}

export { formatDate } from "@/lib/format";

/** Simple accessible data table. */
export function Table({ columns, rows, empty }: { columns: { key: string; label: string; className?: string }[]; rows: Record<string, React.ReactNode>[]; empty?: React.ReactNode }) {
  if (!rows.length) return <>{empty ?? <p className="p-3 text-sm text-slate-500">No items.</p>}</>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-slate-200 text-xs text-slate-500">
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cx("px-2 py-2 font-medium", c.className)}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r, i) => (
            <tr key={(r.__key as string) ?? i} className="align-top">
              {columns.map((c) => (
                <td key={c.key} className={cx("px-2 py-2", c.className)}>
                  {r[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Labels AI output that came from the test-fixture provider. */
export function FixtureLabel({ isFixture }: { isFixture?: boolean }) {
  if (!isFixture) return null;
  return <Badge tone="red">Test fixture: not real AI output</Badge>;
}
