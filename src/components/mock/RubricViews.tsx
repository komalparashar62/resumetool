"use client";
import { useState } from "react";
import { Button, Field, Input, Select, Table } from "@/components/ui";
import { DIMENSION_LABEL, RUBRIC_DIMENSIONS, turnAverage, type RubricDimension } from "@/lib/mock/rubric";
import type { RubricScore } from "@/lib/db/schema";

export function RubricTable({ rubric, note }: { rubric: RubricScore[]; note?: string | null }) {
  const avg = turnAverage(rubric);
  return (
    <div className="space-y-2">
      <Table
        columns={[
          { key: "dim", label: "Dimension" },
          { key: "score", label: "Score" },
          { key: "reason", label: "Reason" },
          { key: "improvement", label: "How to improve" },
        ]}
        rows={rubric.map((r) => ({
          __key: r.dimension,
          dim: DIMENSION_LABEL[r.dimension as RubricDimension] ?? r.dimension,
          score: <span className="font-medium">{r.score}/5</span>,
          reason: r.reason,
          improvement: r.improvement,
        }))}
      />
      <p className="text-sm text-slate-700">
        Average for this answer (computed): <span className="font-medium">{avg ?? "—"}/5</span>
        {note ? ` · ${note}` : ""}
      </p>
      <p className="text-xs text-slate-500">Feedback covers the written answer only — no personality judgements and no hiring predictions.</p>
    </div>
  );
}

/** Manual path: score your own answer on the same rubric. */
export function SelfReviewForm({ onSubmit, busy }: { onSubmit: (rubric: RubricScore[], note: string) => void; busy?: boolean }) {
  const [rows, setRows] = useState(() => Object.fromEntries(RUBRIC_DIMENSIONS.map((d) => [d, { score: "3", reason: "", improvement: "" }])) as Record<RubricDimension, { score: string; reason: string; improvement: string }>);
  const [note, setNote] = useState("");
  const complete = RUBRIC_DIMENSIONS.every((d) => rows[d].reason.trim() && rows[d].improvement.trim());
  return (
    <fieldset className="space-y-3 rounded-md border border-slate-200 p-3">
      <legend className="px-1 text-sm font-medium text-slate-800">Self-review</legend>
      {RUBRIC_DIMENSIONS.map((d) => (
        <div key={d} className="grid gap-2 sm:grid-cols-[10rem_6rem_1fr_1fr]">
          <span className="self-center text-sm font-medium text-slate-700">{DIMENSION_LABEL[d]}</span>
          <Field label="Score">{(id) => <Select id={id} value={rows[d].score} onChange={(e) => setRows((r) => ({ ...r, [d]: { ...r[d], score: e.target.value } }))} options={["1", "2", "3", "4", "5"].map((v) => ({ value: v, label: v }))} />}</Field>
          <Field label="Reason">{(id) => <Input id={id} value={rows[d].reason} onChange={(e) => setRows((r) => ({ ...r, [d]: { ...r[d], reason: e.target.value } }))} />}</Field>
          <Field label="Improvement">{(id) => <Input id={id} value={rows[d].improvement} onChange={(e) => setRows((r) => ({ ...r, [d]: { ...r[d], improvement: e.target.value } }))} />}</Field>
        </div>
      ))}
      <Field label="Overall note (optional)">{(id) => <Input id={id} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      <Button variant="primary" loading={busy} disabled={!complete} onClick={() => onSubmit(RUBRIC_DIMENSIONS.map((d) => ({ dimension: d, score: Number(rows[d].score), reason: rows[d].reason.trim(), improvement: rows[d].improvement.trim() })), note)}>
        Save self-review
      </Button>
    </fieldset>
  );
}
