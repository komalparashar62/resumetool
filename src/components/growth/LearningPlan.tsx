"use client";
import { useState } from "react";
import Link from "next/link";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, ButtonLink, EmptyState, ErrorState, Field, FixtureLabel, Input, LoadingState, Notice, PageHeader, Section, Select, Textarea, formatDate, toast } from "@/components/ui";
import { GrowthNav } from "./GrowthNav";

export interface LearningTask {
  id: string;
  skill: string;
  title: string;
  type: string;
  content: Record<string, any>;
  status: "todo" | "in_progress" | "done";
  priorityScore: number | null;
  goal: string | null;
  targetDate: string | null;
  completedAt: string | null;
  createdAt: string;
}
export interface LearningResource {
  id: string;
  skill: string;
  title: string;
  url: string | null;
  origin: string;
  verifiedAt: string | null;
  notes: string | null;
  isFixture: boolean;
  retrievedAt: string | null;
  snippet: string | null;
}
interface LearningResponse {
  tasks: LearningTask[];
  resources: LearningResource[];
  disclaimer: string;
}

export function TaskStatusSelect({ task, onChanged }: { task: LearningTask; onChanged: () => void }) {
  return (
    <label className="flex items-center gap-1 text-xs text-slate-600">
      <span className="sr-only">Status of {task.title}</span>
      <select
        className="rounded border border-slate-300 px-1.5 py-0.5 text-xs"
        value={task.status}
        onChange={async (e) => {
          try {
            await api(`/api/learning/tasks/${task.id}`, { method: "PATCH", body: { status: e.target.value } });
            onChanged();
          } catch (err) {
            toast(errorMessage(err), "red");
          }
        }}
      >
        <option value="todo">To do</option>
        <option value="in_progress">In progress</option>
        <option value="done">Done</option>
      </select>
      {task.status === "done" && <Badge tone="green">Done{task.completedAt ? ` ${formatDate(task.completedAt)}` : ""}</Badge>}
    </label>
  );
}

function Quiz({ task, onChanged }: { task: LearningTask; onChanged: () => void }) {
  const questions: { question: string; options: string[]; answerIndex: number; explanation: string }[] = task.content.questions ?? [];
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const answered = Object.keys(answers).length;
  const correct = questions.filter((q, i) => answers[i] === q.answerIndex).length;
  return (
    <div className="rounded-md border border-slate-200 p-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">{task.title}</h4>
        <TaskStatusSelect task={task} onChanged={onChanged} />
      </div>
      <ol className="mt-2 flex flex-col gap-3">
        {questions.map((q, i) => (
          <li key={i}>
            <fieldset>
              <legend className="text-sm text-slate-800">
                {i + 1}. {q.question}
              </legend>
              <div className="mt-1 flex flex-col gap-0.5">
                {q.options.map((o, oi) => (
                  <label key={oi} className="flex items-center gap-2 text-sm">
                    <input type="radio" name={`${task.id}-${i}`} checked={answers[i] === oi} onChange={() => setAnswers({ ...answers, [i]: oi })} />
                    {o}
                  </label>
                ))}
              </div>
              {answers[i] !== undefined && (
                <p className={`mt-1 text-xs ${answers[i] === q.answerIndex ? "text-green-800" : "text-red-800"}`} role="status">
                  {answers[i] === q.answerIndex ? "Correct." : `Not quite — the answer is “${q.options[q.answerIndex]}”.`} {q.explanation}
                </p>
              )}
            </fieldset>
          </li>
        ))}
      </ol>
      {answered > 0 && (
        <p className="mt-2 text-xs text-slate-600">
          Score: {correct}/{answered} answered ({questions.length} questions)
        </p>
      )}
    </div>
  );
}

function ResourceList({ skill, resources, onChanged }: { skill: string; resources: LearningResource[]; onChanged: () => void }) {
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState<unknown>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ title: "", url: "", notes: "" });
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-semibold">Resources</h4>
        <Button
          loading={searching}
          onClick={async () => {
            setSearching(true);
            setSearchErr(null);
            try {
              const r = await api<{ created: number }>("/api/learning/resources/search", { method: "POST", body: { skill } });
              toast(`${r.created} resource(s) found`);
              onChanged();
            } catch (e) {
              setSearchErr(e);
            } finally {
              setSearching(false);
            }
          }}
        >
          Find resources (web search)
        </Button>
        <Button variant="ghost" onClick={() => setAdding(!adding)}>
          {adding ? "Cancel" : "Add my own"}
        </Button>
      </div>
      {!!searchErr && (
        <div className="mt-2">
          <ErrorState error={searchErr} title="Resource search unavailable" />
          <p className="mt-1 text-xs text-slate-600">You can still add resources you know about with “Add my own”.</p>
        </div>
      )}
      {adding && (
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <Field label="Title">{(id) => <Input id={id} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />}</Field>
          <Field label="Link">{(id) => <Input id={id} type="url" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://…" />}</Field>
          <Field label="Notes">{(id) => <Input id={id} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />}</Field>
          <div>
            <Button
              variant="primary"
              disabled={!form.title.trim()}
              onClick={async () => {
                try {
                  await api("/api/learning/resources", { method: "POST", body: { skill, title: form.title, url: form.url || null, notes: form.notes || null } });
                  setForm({ title: "", url: "", notes: "" });
                  setAdding(false);
                  onChanged();
                } catch (e) {
                  toast(errorMessage(e), "red");
                }
              }}
            >
              Save resource
            </Button>
          </div>
        </div>
      )}
      {resources.length === 0 ? (
        <p className="mt-1 text-xs text-slate-500">No resources yet.</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-1.5">
          {resources.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 text-sm">
              <div className="min-w-0">
                {r.url ? (
                  <a className="font-medium text-indigo-700 underline" href={r.url} target="_blank" rel="noopener noreferrer nofollow">
                    {r.title}
                  </a>
                ) : (
                  <span className="font-medium">{r.title}</span>
                )}{" "}
                {r.isFixture && <Badge tone="red">TEST FIXTURE</Badge>}{" "}
                {r.origin === "retrieved" ? (
                  <Badge tone="green" title="The link came from a real search retrieval and was recorded as a source.">
                    Retrieved {r.retrievedAt ? formatDate(r.retrievedAt) : ""}
                    {r.verifiedAt ? ` · verified ${formatDate(r.verifiedAt)}` : " · link check failed"}
                  </Badge>
                ) : (
                  <Badge tone={r.verifiedAt ? "blue" : "neutral"}>User-provided{r.verifiedAt ? ` · link checked ${formatDate(r.verifiedAt)}` : " — not verified"}</Badge>
                )}
                {(r.snippet || r.notes) && <p className="text-xs text-slate-600">{r.notes ?? r.snippet}</p>}
              </div>
              <div className="flex gap-1">
                {r.url && (
                  <Button
                    variant="ghost"
                    onClick={async () => {
                      try {
                        const v = await api<{ ok: boolean; message: string }>(`/api/learning/resources/${r.id}/verify`, { method: "POST" });
                        toast(v.message, v.ok ? "green" : "red");
                        onChanged();
                      } catch (e) {
                        toast(errorMessage(e), "red");
                      }
                    }}
                  >
                    Check link
                  </Button>
                )}
                <Button
                  variant="ghost"
                  aria-label={`Remove resource ${r.title}`}
                  onClick={async () => {
                    try {
                      await api(`/api/learning/resources/${r.id}`, { method: "DELETE" });
                      onChanged();
                    } catch (e) {
                      toast(errorMessage(e), "red");
                    }
                  }}
                >
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TaskBlock({ t, onChanged }: { t: LearningTask; onChanged: () => void }) {
  if (t.type === "quiz") return <Quiz task={t} onChanged={onChanged} />;
  return (
    <div className="rounded-md border border-slate-200 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h4 className="text-sm font-semibold">
          <Badge>{t.type}</Badge> {t.title}
        </h4>
        <TaskStatusSelect task={t} onChanged={onChanged} />
      </div>
      {t.content.summary && <p className="mt-1 text-sm text-slate-700">{t.content.summary}</p>}
      {Array.isArray(t.content.keyPoints) && t.content.keyPoints.length > 0 && (
        <ul className="mt-1 list-disc pl-5 text-sm text-slate-700">
          {t.content.keyPoints.map((k: string, i: number) => (
            <li key={i}>{k}</li>
          ))}
        </ul>
      )}
      {t.content.instructions && <p className="mt-1 text-sm text-slate-700">{t.content.instructions}</p>}
      {t.content.deliverable && <p className="mt-1 text-xs text-slate-600">Deliverable: {t.content.deliverable}</p>}
      {t.content.description && <p className="mt-1 text-sm text-slate-700">{t.content.description}</p>}
      {t.content.durationWeeks && <p className="mt-1 text-xs text-slate-600">Estimated duration: {t.content.durationWeeks} week(s)</p>}
      {t.content.notes && <p className="mt-1 text-sm text-slate-700">{t.content.notes}</p>}
    </div>
  );
}

export function LearningPlan() {
  const { data, error, isLoading, mutate } = useApi<LearningResponse>("/api/learning");
  const [form, setForm] = useState({ type: "lesson", skill: "", title: "", notes: "" });
  const [newSkill, setNewSkill] = useState("");

  const planTasks = (data?.tasks ?? []).filter((t) => t.type !== "goal");
  const skills = new Map<string, { name: string; tasks: LearningTask[]; resources: LearningResource[] }>();
  const keyOf = (s: string) => s.trim().toLowerCase();
  for (const t of planTasks) {
    const k = keyOf(t.skill);
    const g = skills.get(k) ?? { name: t.skill, tasks: [], resources: [] };
    g.tasks.push(t);
    skills.set(k, g);
  }
  for (const r of data?.resources ?? []) {
    const k = keyOf(r.skill);
    const g = skills.get(k) ?? { name: r.skill, tasks: [], resources: [] };
    g.resources.push(r);
    skills.set(k, g);
  }
  const groups = [...skills.values()].sort((a, b) => Math.max(0, ...b.tasks.map((t) => t.priorityScore ?? 0)) - Math.max(0, ...a.tasks.map((t) => t.priorityScore ?? 0)) || a.name.localeCompare(b.name));

  return (
    <div>
      <PageHeader title="Learning plan" description="Concise lessons, practical exercises, quizzes and resources for your highest-priority gaps." actions={<ButtonLink href="/growth/gaps">Generate from skill gaps</ButtonLink>} />
      <GrowthNav />
      {isLoading && <LoadingState />}
      {error && <ErrorState error={error} onRetry={() => mutate()} />}
      {data && (
        <div className="flex flex-col gap-4">
          <Notice tone="amber" title="Learning is not experience">
            {data.disclaimer}
          </Notice>
          <Section title="Add a task or skill manually" description="Works without any AI provider.">
            <div className="grid gap-2 sm:grid-cols-4">
              <Field label="Type">
                {(id) => (
                  <Select
                    id={id}
                    value={form.type}
                    onChange={(e) => setForm({ ...form, type: e.target.value })}
                    options={[
                      { value: "lesson", label: "Lesson" },
                      { value: "exercise", label: "Exercise" },
                      { value: "resource", label: "Reading / resource task" },
                    ]}
                  />
                )}
              </Field>
              <Field label="Skill">{(id) => <Input id={id} value={form.skill} onChange={(e) => setForm({ ...form, skill: e.target.value })} placeholder="e.g. Spark" />}</Field>
              <Field label="Title">{(id) => <Input id={id} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />}</Field>
              <Field label="Notes">{(id) => <Textarea id={id} rows={1} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />}</Field>
            </div>
            <Button
              className="mt-2"
              variant="primary"
              disabled={!form.title.trim() || !form.skill.trim()}
              onClick={async () => {
                try {
                  await api("/api/learning/tasks", { method: "POST", body: { type: form.type, skill: form.skill, title: form.title, notes: form.notes || null } });
                  setForm({ ...form, title: "", notes: "" });
                  mutate();
                } catch (e) {
                  toast(errorMessage(e), "red");
                }
              }}
            >
              Add task
            </Button>
          </Section>

          {groups.length === 0 && (
            <EmptyState
              title="No learning plan yet"
              description="Pick gaps on the Skill gaps page to generate lessons, exercises and quizzes, or add tasks manually above."
              action={
                <div className="flex flex-wrap items-end gap-2">
                  <ButtonLink href="/growth/gaps" variant="primary">
                    Open skill gaps
                  </ButtonLink>
                  <Input aria-label="Skill to find resources for" value={newSkill} onChange={(e) => setNewSkill(e.target.value)} placeholder="Skill for resources" className="w-44" />
                  <Button
                    disabled={!newSkill.trim()}
                    onClick={async () => {
                      try {
                        await api("/api/learning/resources/search", { method: "POST", body: { skill: newSkill } });
                        mutate();
                      } catch (e) {
                        toast(errorMessage(e), "red");
                      }
                    }}
                  >
                    Find resources
                  </Button>
                </div>
              }
            />
          )}

          {groups.map((g) => {
            const plans = [...new Set(g.tasks.map((t) => t.content.planId ?? "manual"))];
            const generated = g.tasks.filter((t) => t.content.planId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
            const latestPlan = generated[0]?.content.planId ?? null;
            const current = g.tasks.filter((t) => !t.content.planId || t.content.planId === latestPlan);
            const earlier = g.tasks.filter((t) => t.content.planId && t.content.planId !== latestPlan);
            const done = g.tasks.filter((t) => t.status === "done").length;
            const meta = generated[0]?.content;
            const order = ["lesson", "exercise", "resource", "quiz", "milestone"];
            return (
              <Section
                key={g.name}
                title={g.name}
                description={
                  <>
                    {done}/{g.tasks.length} tasks done
                    {meta?.gapType ? ` · ${meta.gapType === "documentation_gap" ? "documentation gap" : meta.gapType === "skill_gap" ? "skill gap" : meta.gapType}` : ""}
                    {g.tasks[0]?.priorityScore != null ? ` · priority ${g.tasks[0].priorityScore}` : ""}
                    {meta ? ` · generated ${formatDate(meta.generatedAt)} (${meta.promptVersion})` : ""} {meta?.isFixture && <FixtureLabel isFixture />}
                  </>
                }
              >
                <div className="grid gap-3 lg:grid-cols-2">
                  {current
                    .sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type) || (a.content.step ?? 0) - (b.content.step ?? 0))
                    .map((t) => (
                      <TaskBlock key={t.id} t={t} onChanged={() => mutate()} />
                    ))}
                </div>
                {earlier.length > 0 && (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-sm text-slate-600">Earlier plans ({plans.length - 1}) — {earlier.length} task(s), progress kept</summary>
                    <div className="mt-2 grid gap-3 lg:grid-cols-2">
                      {earlier.map((t) => (
                        <TaskBlock key={t.id} t={t} onChanged={() => mutate()} />
                      ))}
                    </div>
                  </details>
                )}
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <ResourceList skill={g.name} resources={g.resources} onChanged={() => mutate()} />
                </div>
              </Section>
            );
          })}
          <p className="text-xs text-slate-500">
            Milestones also appear on your <Link className="underline" href="/growth/roadmap">career roadmap</Link>, where you can set target dates and goals.
          </p>
        </div>
      )}
    </div>
  );
}
