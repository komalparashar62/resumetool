"use client";
import type { ResumeValidation } from "@/lib/resume/types";
import { Badge, Notice, formatDate } from "@/components/ui";
import { CheckBadge, WarningsList } from "./shared";

/** Per-check pass/warn/fail table across PDF, DOCX and TXT generated from the same canonical resume. */
export function ValidationReport({ validation, onSelectEntry }: { validation: ResumeValidation | null; onSelectEntry?: (id: string) => void }) {
  if (!validation?.formats) return <p className="text-sm text-slate-600">Not validated yet. Run the ATS checks to render all three formats and test the extracted text.</p>;
  const keys: { key: string; label: string; critical: boolean }[] = [];
  for (const f of validation.formats) for (const c of f.checks) if (!keys.some((k) => k.key === c.key)) keys.push({ key: c.key, label: c.label, critical: c.critical });
  const formats = validation.formats.map((f) => f.format);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {validation.passed ? <Badge tone="green">Critical checks and claims pass</Badge> : <Badge tone="red">Not validated</Badge>}
        <span className="text-slate-600">
          Checked {formatDate(validation.checkedAt, true)} · locale {validation.localeCode} rule v{validation.localeRuleVersion ?? "?"}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">ATS validation checks per format</caption>
          <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th scope="col" className="px-2 py-2">Check</th>
              {formats.map((f) => (
                <th key={f} scope="col" className="px-2 py-2">
                  {f.toUpperCase()}
                </th>
              ))}
              <th scope="col" className="px-2 py-2">Detail</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {keys.map((k) => {
              const per = validation.formats.map((f) => f.checks.find((c) => c.key === k.key));
              const worst = per.find((c) => c?.status === "fail") ?? per.find((c) => c?.status === "warn") ?? per[0];
              return (
                <tr key={k.key} className="align-top">
                  <th scope="row" className="px-2 py-2 font-medium text-slate-800">
                    {k.label}
                    {k.critical && <span className="ml-1 text-xs font-normal text-slate-500">(critical)</span>}
                  </th>
                  {per.map((c, i) => (
                    <td key={i} className="px-2 py-2">
                      {c ? <CheckBadge status={c.status} /> : <span className="text-xs text-slate-400">n/a</span>}
                    </td>
                  ))}
                  <td className="px-2 py-2 text-slate-700">{worst?.detail}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {validation.blockingClaims.length > 0 && (
        <div>
          <h3 className="mb-1 text-sm font-medium text-slate-800">Blocking claims</h3>
          <WarningsList warnings={validation.blockingClaims} onSelectEntry={onSelectEntry} />
        </div>
      )}
      <Notice tone="neutral">These checks test the text that can be extracted from the files CareerOS produced for this template. They cannot guarantee compatibility with every employer&apos;s applicant tracking system.</Notice>
    </div>
  );
}
