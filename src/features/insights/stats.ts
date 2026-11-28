import { deadlineMs } from "@/features/activities/schedule";
import { addDays, eachDay, startOfWeek, type LocalDate } from "@/lib/dates";
import type { AppState } from "@/types";

export interface DayActivityStat {
  date: LocalDate;
  scheduled: number;
  completed: number;
  missed: number;
}

export interface WeekStat {
  weekStart: LocalDate;
  completed: number;
  missed: number;
  /** completed / (completed + missed), null if nothing was decided that week. */
  rate: number | null;
}

export interface ActivityInsights {
  days: DayActivityStat[];
  weeks: WeekStat[];
  completed: number;
  missed: number;
  open: number;
  rate: number | null;
}

/**
 * All figures come from occurrence + completion records.
 * "Missed" = past its deadline with no completion. Cancelled and rescheduled-away occurrences are excluded.
 * Open (not yet due) occurrences are neither completed nor missed, so they never lower the rate.
 */
export function activityInsights(state: AppState, from: LocalDate, to: LocalDate, nowMs: number, weekStart: 0 | 1 | 6 = 1): ActivityInsights {
  const done = new Set(state.completions.map((c) => c.occurrenceId));
  const rest = new Set(state.profile.restDays.map((r) => r.date));
  const by = new Map<LocalDate, DayActivityStat>();
  for (const d of eachDay(from, to)) by.set(d, { date: d, scheduled: 0, completed: 0, missed: 0 });
  let open = 0;
  for (const o of state.occurrences) {
    const row = by.get(o.date);
    if (!row || o.state === "cancelled" || o.state === "rescheduled") continue;
    if (rest.has(o.date) && !done.has(o.id)) continue; // a declared rest day: what was not done does not count either way
    row.scheduled++;
    if (done.has(o.id)) row.completed++;
    else if (nowMs > deadlineMs(o)) row.missed++;
    else open++;
  }
  const days = Array.from(by.values());
  const weeksMap = new Map<LocalDate, WeekStat>();
  for (const d of days) {
    const ws = startOfWeek(d.date, weekStart);
    const w = weeksMap.get(ws) ?? { weekStart: ws, completed: 0, missed: 0, rate: null };
    w.completed += d.completed;
    w.missed += d.missed;
    weeksMap.set(ws, w);
  }
  const weeks = Array.from(weeksMap.values()).map((w) => ({ ...w, rate: w.completed + w.missed ? Math.round((w.completed / (w.completed + w.missed)) * 1000) / 10 : null }));
  const completed = days.reduce((s, d) => s + d.completed, 0);
  const missed = days.reduce((s, d) => s + d.missed, 0);
  return { days, weeks, completed, missed, open, rate: completed + missed ? Math.round((completed / (completed + missed)) * 1000) / 10 : null };
}

export function rangeFor(preset: "7" | "30" | "90", today: LocalDate): { from: LocalDate; to: LocalDate } {
  return { from: addDays(today, -(Number(preset) - 1)), to: today };
}
