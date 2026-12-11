/**
 * Pure preparation-schedule builder (FR-15). Deterministic: same inputs → same tasks and stable task keys,
 * so regenerating a plan can preserve completion. Dates are calendar dates (YYYY-MM-DD, UTC arithmetic).
 */

export type PrepCategory = "company_research" | "story_review" | "case" | "metrics" | "practice" | "readiness";

export interface ScheduleRound {
  id: string;
  name: string;
  type: string;
  reported: boolean;
}

export interface ScheduleInput {
  interviewDate: string | null;
  today: string;
  hoursPerDay: number | null;
  defaultDays: number;
  gaps: string[];
  rounds: ScheduleRound[];
  hasResearch: boolean;
}

export interface ScheduledTask {
  taskKey: string;
  title: string;
  description: string;
  category: PrepCategory;
  dayIndex: number;
  dueDate: string | null;
  isInferred: boolean;
  sortOrder: number;
  estimatedMinutes: number;
}

export interface ScheduleResult {
  tasks: ScheduledTask[];
  days: number;
  dateKnown: boolean;
  compressed: boolean;
  startDate: string | null;
  notes: string[];
}

export const MAX_WINDOW_DAYS = 14;

const DAY = 86400_000;

export function toDateOnly(s: string | null | undefined): string | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s.trim());
  if (m) {
    const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    return isNaN(t) ? null : new Date(t).toISOString().slice(0, 10);
  }
  const t = Date.parse(s);
  return isNaN(t) ? null : new Date(t).toISOString().slice(0, 10);
}

export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
}

export function diffDays(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY);
}

export function slugKey(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "item"
  );
}

interface Candidate {
  taskKey: string;
  title: string;
  description: string;
  category: PrepCategory;
  isInferred: boolean;
  minutes: number;
  optional: boolean;
  dropRank: number; // higher = dropped first when time is short
}

export function buildPrepSchedule(input: ScheduleInput): ScheduleResult {
  const today = toDateOnly(input.today) ?? new Date().toISOString().slice(0, 10);
  const interview = toDateOnly(input.interviewDate);
  const defaultDays = Math.max(1, Math.min(30, Math.round(input.defaultDays || 7)));
  const notes: string[] = [];
  let window: number;
  let startDate: string | null = null;
  let compressed = false;

  if (interview) {
    const until = diffDays(interview, today);
    if (until <= 0) {
      window = 1;
      startDate = today;
      compressed = true;
      notes.push(until === 0 ? "The interview is today: only essential tasks are scheduled." : "The interview date has passed: update the date to reschedule.");
    } else {
      window = Math.min(until, MAX_WINDOW_DAYS);
      startDate = addDays(interview, -window);
      if (window < defaultDays) {
        compressed = true;
        notes.push(`Interview in ${until} day${until === 1 ? "" : "s"}: the ${defaultDays}-day sequence is compressed.`);
      }
    }
  } else {
    window = defaultDays;
    notes.push(`Interview date unknown: default ${defaultDays}-day sequence. Add the date to schedule real due dates.`);
  }

  const gapLimit = window <= 2 ? 2 : 5;
  const gaps = [...new Set(input.gaps.map((g) => g.trim()).filter(Boolean))];
  if (gaps.length > gapLimit) {
    compressed = compressed || window <= 2;
    notes.push(`${gaps.length - gapLimit} lower-priority gap topic(s) omitted to fit the time available.`);
  }

  const c: Candidate[] = [];
  c.push({
    taskKey: "company_research",
    title: input.hasResearch ? "Review the company brief and note three talking points" : "Research the company (brief unavailable — paste sources or add notes)",
    description: input.hasResearch ? "Read the sourced brief: products, business model, recent developments, hiring process. Note what is unknown." : "Company research is unavailable. Paste public sources or add notes in the Company tab, then review them.",
    category: "company_research",
    isInferred: true,
    minutes: 45,
    optional: false,
    dropRank: 0,
  });
  c.push({ taskKey: "story_review", title: "Review your STAR stories and evidence for likely questions", description: "Match each likely behavioural question to an approved story or evidence item. Note missing examples.", category: "story_review", isInferred: true, minutes: 60, optional: false, dropRank: 0 });
  for (const r of input.rounds) {
    c.push({
      taskKey: `round:${slugKey(r.id || r.name)}`,
      title: `Prepare for the ${r.name} round`,
      description: `${r.reported ? "Reported round" : "Inferred round (not confirmed by the employer)"} — type: ${r.type.replace(/_/g, " ")}. Review the questions mapped to this round.`,
      category: "practice",
      isInferred: !r.reported,
      minutes: 45,
      optional: true,
      dropRank: 2,
    });
  }
  c.push({ taskKey: "case:product", title: "Practise a role-specific product case", description: "Work through a strategy, discovery or prioritisation case out loud with a clear structure and explicit assumptions.", category: "case", isInferred: true, minutes: 60, optional: false, dropRank: 0 });
  c.push({ taskKey: "metrics", title: "Practise metrics and analytics questions", description: "Define success metrics for a feature, diagnose a metric drop, and explain trade-offs. Use hypothetical numbers only when labelled as such.", category: "metrics", isInferred: true, minutes: 45, optional: false, dropRank: 0 });
  gaps.slice(0, gapLimit).forEach((g, i) =>
    c.push({ taskKey: `gap:${slugKey(g)}`, title: `Prepare an honest answer for the gap: ${g}`, description: "Explain related experience truthfully, what you would do to close the gap, and avoid overstating.", category: "practice", isInferred: true, minutes: 30, optional: i > 0, dropRank: 3 + i }),
  );
  c.push({ taskKey: "practice:rehearse", title: "Rehearse aloud: introduction, motivation and behavioural answers", description: "Time your introduction (about 2 minutes) and practise answers using your saved outlines.", category: "practice", isInferred: true, minutes: 45, optional: true, dropRank: 1 });

  // Trim optional tasks when the available hours cannot cover everything.
  const readiness: Candidate = { taskKey: "readiness", title: "Final readiness check", description: "Confirm logistics, questions to ask, compensation preparation and a last skim of your stories. Rest.", category: "readiness", isInferred: true, minutes: 30, optional: false, dropRank: 0 };
  if (input.hoursPerDay && input.hoursPerDay > 0) {
    const capacity = input.hoursPerDay * 60 * window;
    let total = c.reduce((s, x) => s + x.minutes, readiness.minutes);
    const droppable = c.filter((x) => x.optional).sort((a, b) => b.dropRank - a.dropRank);
    let dropped = 0;
    for (const d of droppable) {
      if (total <= capacity) break;
      c.splice(c.indexOf(d), 1);
      total -= d.minutes;
      dropped++;
    }
    if (dropped) {
      compressed = true;
      notes.push(`${dropped} optional task(s) omitted to fit ${input.hoursPerDay} hour(s) per day.`);
    }
    if (total > capacity) notes.push("Essential tasks exceed the available time; prioritise company review, stories and the readiness check.");
  }

  const n = c.length;
  const slots = window > 1 ? window - 1 : 1;
  const tasks: ScheduledTask[] = c.map((x, i) => {
    const dayIndex = window > 1 ? Math.floor((i * slots) / n) : 0;
    return { taskKey: x.taskKey, title: x.title, description: x.description, category: x.category, dayIndex, dueDate: startDate ? addDays(startDate, dayIndex) : null, isInferred: x.isInferred, sortOrder: i, estimatedMinutes: x.minutes };
  });
  const lastDay = window - 1;
  tasks.push({ taskKey: readiness.taskKey, title: readiness.title, description: readiness.description, category: "readiness", dayIndex: lastDay, dueDate: startDate ? addDays(startDate, lastDay) : null, isInferred: true, sortOrder: tasks.length, estimatedMinutes: readiness.minutes });
  return { tasks, days: window, dateKnown: !!interview, compressed, startDate, notes };
}

export interface ExistingTask {
  id: string;
  taskKey: string | null;
  completedAt: string | null;
  origin: string;
}

export interface MergeResult {
  update: { id: string; task: ScheduledTask; completedAt: string | null }[];
  create: ScheduledTask[];
  removeIds: string[];
  keepIds: string[];
}

/**
 * Merge a newly built schedule into the existing tasks without erasing progress:
 * - tasks with the same taskKey are updated in place and keep their completion;
 * - completed plan tasks no longer in the schedule are kept;
 * - manual tasks (and tasks from mock interviews, feedback, learning) are never touched;
 * - only obsolete, not-completed plan tasks are removed.
 */
export function mergePrepTasks(existing: ExistingTask[], next: ScheduledTask[]): MergeResult {
  const res: MergeResult = { update: [], create: [], removeIds: [], keepIds: [] };
  const planTasks = existing.filter((t) => t.origin === "plan");
  const byKey = new Map<string, ExistingTask>();
  for (const t of planTasks) {
    if (!t.taskKey) continue;
    const prev = byKey.get(t.taskKey);
    // Prefer a completed duplicate so completion is never lost.
    if (!prev || (!prev.completedAt && t.completedAt)) byKey.set(t.taskKey, t);
  }
  const used = new Set<string>();
  for (const task of next) {
    const match = byKey.get(task.taskKey);
    if (match && !used.has(match.id)) {
      used.add(match.id);
      res.update.push({ id: match.id, task, completedAt: match.completedAt });
    } else res.create.push(task);
  }
  for (const t of existing) {
    if (used.has(t.id)) continue;
    if (t.origin !== "plan" || t.completedAt) res.keepIds.push(t.id);
    else res.removeIds.push(t.id);
  }
  return res;
}
