"use client";
import type { ResumeDiff } from "@/lib/resume/types";
import { Badge } from "@/components/ui";

export function DiffView({ diff, emptyText = "No previous version to compare with." }: { diff: ResumeDiff | null | undefined; emptyText?: string }) {
  if (!diff) return <p className="text-sm text-slate-600">{emptyText}</p>;
  const total = diff.added.length + diff.removed.length + diff.reworded.length;
  return (
    <div className="space-y-3 text-sm">
      <p className="text-slate-700">
        {diff.added.length} added · {diff.removed.length} removed · {diff.reworded.length} reworded · {diff.unchanged} unchanged
        {!diff.baseVersionId && " (first version — everything is new)"}
      </p>
      {total === 0 && <p className="text-slate-600">No changes in entries.</p>}
      {diff.reworded.length > 0 && (
        <div>
          <h3 className="mb-1 font-medium text-slate-800">Reworded</h3>
          <ul className="space-y-2">
            {diff.reworded.map((r) => (
              <li key={r.entryId} className="rounded border border-slate-200 p-2">
                <span className="text-xs text-slate-500">{r.section}</span>
                <p className="mt-0.5">
                  <Badge tone="red">Before</Badge> <del className="text-slate-600">{r.before}</del>
                </p>
                <p className="mt-0.5">
                  <Badge tone="green">After</Badge> <ins className="no-underline">{r.after}</ins>
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
      {diff.added.length > 0 && (
        <div>
          <h3 className="mb-1 font-medium text-slate-800">Added</h3>
          <ul className="space-y-1">
            {diff.added.map((a) => (
              <li key={a.entryId}>
                <Badge tone="green">Added</Badge> <span className="text-xs text-slate-500">{a.section}</span> {a.text}
              </li>
            ))}
          </ul>
        </div>
      )}
      {diff.removed.length > 0 && (
        <div>
          <h3 className="mb-1 font-medium text-slate-800">Removed</h3>
          <ul className="space-y-1">
            {diff.removed.map((a) => (
              <li key={a.entryId}>
                <Badge tone="red">Removed</Badge> <span className="text-xs text-slate-500">{a.section}</span> <del>{a.text}</del>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
