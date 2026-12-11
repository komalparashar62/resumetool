"use client";
import { useState } from "react";
import { api, errorMessage } from "@/lib/client/api";
import { Badge, Button, Checkbox, Field, Input, formatDate, toast } from "@/components/ui";
import { taskCategoryLabel } from "@/lib/interview/categories";
import type { PlanViewData, Task } from "./types";

export function PrepSchedule({ data, onChanged }: { data: PlanViewData; onChanged: () => void }) {
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [adding, setAdding] = useState(false);
  const sched = data.plan?.extras.schedule;
  const groups = new Map<string, Task[]>();
  for (const t of data.tasks) {
    const key = t.dayIndex == null ? (t.dueDate ? `date:${t.dueDate}` : "unscheduled") : `day:${String(t.dayIndex).padStart(3, "0")}`;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const keys = [...groups.keys()].sort();

  const toggle = async (t: Task, v: boolean) => {
    try {
      await api(`/api/prep-tasks/${t.id}`, { method: "PATCH", body: { completed: v } });
      onChanged();
    } catch (e) {
      toast(errorMessage(e), "red");
    }
  };
  const add = async () => {
    setAdding(true);
    try {
      await api(`/api/jobs/${data.job.id}/interview-plan/tasks`, { method: "POST", body: { title, dueDate: due || null } });
      setTitle("");
      setDue("");
      onChanged();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {sched && (
        <div className="text-sm text-slate-600">
          {sched.dateKnown ? `Scheduled over ${sched.days} day(s) before the interview.` : `Default ${sched.days}-day sequence (interview date unknown).`} {sched.compressed && <Badge tone="amber">Compressed</Badge>}
          {sched.notes.length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-xs">
              {sched.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {keys.map((k) => {
        const tasks = groups.get(k)!;
        const first = tasks[0];
        const label = k === "unscheduled" ? "Unscheduled" : k.startsWith("date:") ? formatDate(first.dueDate) : `Day ${first.dayIndex! + 1}${first.dueDate ? ` · ${formatDate(first.dueDate)}` : ""}`;
        return (
          <div key={k}>
            <h4 className="mb-1 text-xs font-semibold uppercase text-slate-500">{label}</h4>
            <ul className="flex flex-col gap-1.5">
              {tasks.map((t) => (
                <li key={t.id} className="flex flex-wrap items-start justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-2">
                  <div className="min-w-0 flex-1">
                    <Checkbox checked={!!t.completedAt} onChange={(v) => toggle(t, v)} label={<span className={t.completedAt ? "text-slate-500 line-through" : "text-slate-900"}>{t.title}</span>} />
                    {t.description && <p className="ml-6 text-xs text-slate-500">{t.description}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <Badge>{taskCategoryLabel(t.category)}</Badge>
                    {t.origin === "manual" ? <Badge tone="blue">Manual</Badge> : t.origin !== "plan" ? <Badge tone="blue">From {t.origin}</Badge> : t.isInferred ? <Badge>Inferred topic</Badge> : <Badge tone="green">Reported round</Badge>}
                    {t.completedAt && <Badge tone="green">Done {formatDate(t.completedAt)}</Badge>}
                    {t.origin === "manual" && (
                      <Button
                        variant="ghost"
                        onClick={async () => {
                          try {
                            await api(`/api/prep-tasks/${t.id}`, { method: "DELETE" });
                            onChanged();
                          } catch (e) {
                            toast(errorMessage(e), "red");
                          }
                        }}
                      >
                        Delete
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <div className="grid gap-2 rounded-md border border-dashed border-slate-300 p-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
        <Field label="Add a manual task">{(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Ask recruiter about the case format" />}</Field>
        <Field label="Due date (optional)">{(id) => <Input id={id} type="date" value={due} onChange={(e) => setDue(e.target.value)} />}</Field>
        <Button loading={adding} disabled={!title.trim()} onClick={add}>
          Add task
        </Button>
      </div>
    </div>
  );
}
