import { Check, Lock } from "lucide-react";
import { storageIsTemporary } from "@/lib/paths";

/** A small, true-to-the-product preview: the same pieces the app shows after you sign in. */
function ProductPreview() {
  const companies = [
    { l: "G", c: "bg-sky-100 text-sky-700", t: "Product Manager, Growth", s: "Interviewing", d: "bg-amber-500" },
    { l: "M", c: "bg-violet-100 text-violet-700", t: "Senior Product Manager", s: "Applied", d: "bg-violet-500" },
    { l: "A", c: "bg-emerald-100 text-emerald-700", t: "Product Lead, Payments", s: "Offer", d: "bg-emerald-500" },
  ];
  return (
    <div aria-hidden className="relative w-full max-w-[420px]">
      <div className="rounded-2xl bg-white p-5 shadow-[0_24px_60px_-20px_rgba(30,35,90,0.35)] ring-1 ring-indigo-950/5">
        <div className="flex items-center justify-between">
          <p className="text-[12px] font-medium text-slate-500">Fit verdict</p>
          <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800 ring-1 ring-inset ring-emerald-200">Strong fit</span>
        </div>
        <div className="mt-2 flex items-end gap-3">
          <p className="tabular text-[44px] font-semibold leading-none tracking-tight text-emerald-600">
            82<span className="text-[22px] opacity-60">%</span>
          </p>
          <p className="pb-1 text-[13px] font-semibold text-slate-900">Strong alignment</p>
        </div>
        <div className="mt-4 flex h-2 gap-0.5 overflow-hidden rounded-full">
          <span className="rounded-l-full bg-emerald-500" style={{ flexGrow: 6 }} />
          <span className="bg-amber-400" style={{ flexGrow: 2 }} />
          <span className="bg-rose-300" style={{ flexGrow: 1 }} />
          <span className="rounded-r-full bg-slate-200" style={{ flexGrow: 1 }} />
        </div>
        <p className="mt-2 text-[11.5px] text-slate-500">6 supported, 2 partial, 1 no evidence, 1 unknown</p>
      </div>
      <div className="ml-8 mt-3 rounded-2xl bg-white p-2 shadow-[0_24px_60px_-24px_rgba(30,35,90,0.3)] ring-1 ring-indigo-950/5">
        {companies.map((c) => (
          <div key={c.t} className="flex items-center gap-2.5 rounded-lg px-2 py-2">
            <span className={`grid h-7 w-7 place-items-center rounded-lg text-[12px] font-semibold ${c.c}`}>{c.l}</span>
            <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-slate-800">{c.t}</span>
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-600 ring-1 ring-inset ring-slate-200">
              <span className={`h-1.5 w-1.5 rounded-full ${c.d}`} />
              {c.s}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="grid min-h-screen bg-white lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <div className="flex items-center gap-2">
          <span aria-hidden className="grid h-7 w-7 place-items-center rounded-lg bg-indigo-600 text-[12px] font-semibold text-white">
            C
          </span>
          <span className="text-[16px] font-semibold tracking-tight text-slate-900">CareerOS</span>
        </div>
        <div className="flex flex-1 items-center py-10">
          <div className="mx-auto w-full max-w-[360px]">
            {storageIsTemporary() && (
              <p role="alert" className="mb-6 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] text-red-900">
                <strong>Temporary storage:</strong> this hosting has no permanent disk, so accounts and data can be wiped without warning.
              </p>
            )}
            {children}
          </div>
        </div>
        <p className="flex items-center gap-1.5 text-[12px] text-slate-500">
          <Lock size={13} aria-hidden />
          Private to this computer. Your data stays in its local data folder.
        </p>
      </div>
      <div className="relative hidden overflow-hidden bg-[#eef0fb] lg:flex lg:flex-col lg:justify-center lg:px-14">
        <div className="relative">
          <h2 className="max-w-md text-[26px] font-semibold leading-tight tracking-tight text-slate-900">Know where you stand on every application.</h2>
          <ul className="mt-4 flex flex-col gap-2 text-[14px] text-slate-700">
            {["See how your real experience covers each job before you apply", "Tailored resumes built only from facts you approved", "Every application, interview and follow-up in one place"].map((t) => (
              <li key={t} className="flex items-start gap-2">
                <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-indigo-600 text-white">
                  <Check size={10} strokeWidth={3} aria-hidden />
                </span>
                {t}
              </li>
            ))}
          </ul>
          <div className="mt-10">
            <ProductPreview />
          </div>
        </div>
      </div>
    </main>
  );
}
