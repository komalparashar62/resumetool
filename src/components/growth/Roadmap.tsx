"use client";
import { useState } from "react";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, ConfirmDialog, EmptyState, ErrorState, Field, Input, LoadingState, Notice, PageHeader, Section, Select, Textarea, formatDate, toast } from "@/components/ui";
import { GrowthNav } from "./GrowthNav";
import { TaskStatusSelect, type LearningTask } from "./LearningPlan";

export function Roadmap() {
  const { data, error, isLoading, mutate } = useApi<{ tasks: LearningTask[]; disclaimer: string }>("/api/learning");
  const [form, setForm] = useState({ type: "goal", title: "", skill: "", targetDate: "", goal: "" });
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<LearningTask | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  const items = (data?.tasks ?? []).filter((t) => t.type === "goal" || t.type === "milestone").sort((a, b) => (a.targetDate ?? "9999").localeCompare(b.targetDate ?? "9999") || a.createdAt.localeCompare(b.createdAt));
  const progress = (skill: string) => {
    const rel = (data?.tasks ?? []).filter((t) => t.type !== "goal" && t.skill.toLowerCase() === skill.toLowerCase());
    return { done: rel.filter((t) => t.status === "done").length, total: rel.length };
  };

  return (
    <div>
      <PageHeader title="Career roadmap" description="Goals and milestones with target dates. Generated learning plans add milestones here; you control dates and status." />
      <GrowthNav />
      {isLoading && <LoadingState />}
      {error && <ErrorState error={error} onRetry={() => mutate()} />}
      {data && (
        <div className="flex flex-col gap-4">
          <Notice tone="amber">{data.disclaimer}</Notice>
          <Section title="Add a goal or milestone">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
              <Field label="Type">
                {(id) => (
                  <Select
                    id={id}
                    value={form.type}
                    onChange={(e) => setForm({ ...form, type: e.target.value })}
                    options={[
                      { value: "goal", label: "Goal" },
                      { value: "milestone", label: "Milestone" },
                    ]}
                  />
                )}
              </Field>
              <Field label="Title" required>
                {(id) => <Input id={id} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Ship a Spark side project" />}
              </Field>
              <Field label="Related skill">{(id) => <Input id={id} value={form.skill} onChange={(e) => setForm({ ...form, skill: e.target.value })} />}</Field>
              <Field label="Target date">{(id) => <Input id={id} type="date" value={form.targetDate} onChange={(e) => setForm({ ...form, targetDate: e.target.value })} />}</Field>
              <Field label="Why / success criteria">{(id) => <Textarea id={id} rows={1} value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} />}</Field>
            </div>
            <Button
              className="mt-2"
              variant="primary"
              loading={saving}
              disabled={!form.title.trim()}
              onClick={async () => {
                setSaving(true);
                try {
                  await api("/api/learning/tasks", { method: "POST", body: { type: form.type, title: form.title, skill: form.skill || null, targetDate: form.targetDate || null, goal: form.goal || null } });
                  setForm({ type: form.type, title: "", skill: "", targetDate: "", goal: "" });
                  mutate();
                } catch (e) {
                  toast(errorMessage(e), "red");
                } finally {
                  setSaving(false);
                }
              }}
            >
              Add to roadmap
            </Button>
          </Section>

          <Section title="Timeline">
            {items.length === 0 ? (
              <EmptyState title="Your roadmap is empty" description="Add a goal above, or generate a learning plan to get suggested milestones." />
            ) : (
              <ol className="relative ml-2 border-l border-slate-300">
                {items.map((t) => {
                  const overdue = t.targetDate && t.targetDate < today && t.status !== "done";
                  const p = t.skill && t.skill !== "general" ? progress(t.skill) : null;
                  return (
                    <li key={t.id} className="mb-4 ml-4">
                      <span className={`absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border border-white ${t.status === "done" ? "bg-green-500" : overdue ? "bg-red-500" : "bg-indigo-500"}`} aria-hidden />
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={t.type === "goal" ? "violet" : "blue"}>{t.type === "goal" ? "Goal" : "Milestone"}</Badge>
                        <span className="text-sm font-semibold text-slate-900">{t.title}</span>
                        {t.skill && t.skill !== "general" && <Badge>{t.skill}</Badge>}
                        {overdue && <Badge tone="red">Overdue</Badge>}
                        {t.content.source === "learning_plan" && <Badge>From learning plan{t.content.durationWeeks ? ` · ~${t.content.durationWeeks} wk` : ""}</Badge>}
                      </div>
                      {(t.goal || t.content.description) && <p className="mt-0.5 text-sm text-slate-700">{t.goal ?? t.content.description}</p>}
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-600">
                        <label className="flex items-center gap-1">
                          Target date
                          <input
                            type="date"
                            className="rounded border border-slate-300 px-1 py-0.5"
                            value={t.targetDate ?? ""}
                            onChange={async (e) => {
                              try {
                                await api(`/api/learning/tasks/${t.id}`, { method: "PATCH", body: { targetDate: e.target.value || null } });
                                mutate();
                              } catch (err) {
                                toast(errorMessage(err), "red");
                              }
                            }}
                          />
                        </label>
                        <span>{t.targetDate ? formatDate(t.targetDate) : "No target date"}</span>
                        <TaskStatusSelect task={t} onChanged={() => mutate()} />
                        {p && p.total > 0 && (
                          <span>
                            Learning tasks for {t.skill}: {p.done}/{p.total} done
                          </span>
                        )}
                        <Button variant="ghost" onClick={() => setDeleting(t)}>
                          Delete
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </Section>
        </div>
      )}
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        danger
        title="Delete from roadmap?"
        confirmLabel="Delete"
        impact={<p>“{deleting?.title}” will be removed. Other learning tasks are not affected.</p>}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await api(`/api/learning/tasks/${deleting.id}`, { method: "DELETE" });
            setDeleting(null);
            mutate();
          } catch (e) {
            toast(errorMessage(e), "red");
          }
        }}
      />
    </div>
  );
}
