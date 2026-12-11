"use client";
import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client/api";
import { Button, Checkbox, Field, Input, Select, toast } from "@/components/ui";
import { ROUND_TYPES } from "@/lib/interview/categories";
import type { Round } from "./types";

/** User-editable interview rounds. "Reported" = confirmed by the employer/recruiter; otherwise inferred. */
export function RoundsEditor({ jobId, rounds, onSaved }: { jobId: string; rounds: Round[]; onSaved: () => void }) {
  const [items, setItems] = useState<Round[]>(rounds);
  const [busy, setBusy] = useState(false);
  useEffect(() => setItems(rounds), [JSON.stringify(rounds)]);
  const set = (i: number, patch: Partial<Round>) => setItems((s) => s.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/jobs/${jobId}/interview-plan`, { method: "PATCH", body: { rounds: items.filter((r) => r.name.trim()).map((r) => ({ id: r.id, name: r.name, type: r.type, reported: r.reported, date: r.date || null })) } });
      toast("Rounds saved; schedule updated");
      onSaved();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      {items.length === 0 && <p className="text-sm text-slate-500">No rounds yet. Add the rounds you know about.</p>}
      {items.map((r, i) => (
        <div key={r.id || i} className="grid gap-2 rounded border border-slate-200 p-2 sm:grid-cols-[1.5fr_1fr_1fr_auto_auto] sm:items-end">
          <Field label="Round name">{(id) => <Input id={id} value={r.name} onChange={(e) => set(i, { name: e.target.value })} />}</Field>
          <Field label="Type">{(id) => <Select id={id} value={r.type} onChange={(e) => set(i, { type: e.target.value })} options={[...new Set([...ROUND_TYPES, r.type])].map((t) => ({ value: t, label: t.replace(/_/g, " ") }))} />}</Field>
          <Field label="Date (optional)">{(id) => <Input id={id} type="date" value={r.date ?? ""} onChange={(e) => set(i, { date: e.target.value || null })} />}</Field>
          <Checkbox label="Reported by employer" checked={r.reported} onChange={(v) => set(i, { reported: v })} />
          <Button variant="ghost" onClick={() => setItems((s) => s.filter((_, j) => j !== i))}>
            Remove
          </Button>
        </div>
      ))}
      <div className="flex gap-2">
        <Button onClick={() => setItems((s) => [...s, { id: "", name: "", type: "other", reported: false, date: null }])}>Add round</Button>
        <Button variant="primary" loading={busy} onClick={save}>
          Save rounds
        </Button>
      </div>
    </div>
  );
}
