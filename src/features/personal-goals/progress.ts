import type { Goal, ProgressEntry } from "@/types";

export interface PersonalProgress {
  current: number;
  target: number;
  percent: number; // 0–100 capped
  label: string;
  done: boolean;
}

/**
 * Explicit progress rules per measurement type (no implicit progress from activities):
 *  - milestone : completed milestones / total milestones
 *  - quantity  : sum of logged entries (e.g. books)           / targetValue
 *  - duration  : sum of confirmed minutes                      / targetValue (minutes)
 *  - completion: 0 or 1 — only the user marking it done
 */
export function personalProgress(goal: Goal, entries: ProgressEntry[]): PersonalProgress {
  const sum = entries.filter((e) => e.goalId === goal.id).reduce((s, e) => s + e.delta, 0);
  switch (goal.measurement) {
    case "milestone": {
      const ms = goal.milestones ?? [];
      const done = ms.filter((m) => m.doneAt).length;
      const pct = ms.length ? Math.round((done / ms.length) * 100) : 0;
      return { current: done, target: ms.length, percent: pct, label: `${done} of ${ms.length} milestones`, done: ms.length > 0 && done === ms.length };
    }
    case "quantity": {
      const t = goal.targetValue ?? 0;
      const cur = Math.max(0, sum);
      return { current: cur, target: t, percent: t ? Math.min(100, Math.floor((cur / t) * 100)) : 0, label: `${cur} of ${t} ${goal.unit ?? ""}`.trim(), done: t > 0 && cur >= t };
    }
    case "duration": {
      const t = goal.targetValue ?? 0;
      const cur = Math.max(0, sum);
      return { current: cur, target: t, percent: t ? Math.min(100, Math.floor((cur / t) * 100)) : 0, label: `${formatMinutes(cur)} of ${formatMinutes(t)}`, done: t > 0 && cur >= t };
    }
    case "completion":
    default: {
      const done = goal.status === "completed" || sum >= 1;
      return { current: done ? 1 : 0, target: 1, percent: done ? 100 : 0, label: done ? "Done" : "Not done yet", done };
    }
  }
}

export function formatMinutes(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}
