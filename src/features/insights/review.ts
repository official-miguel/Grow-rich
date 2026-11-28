import { deadlineMs } from "@/features/activities/schedule";
import { activityInsights } from "@/features/insights/stats";
import { addDays, eachDay, startOfWeek, weekdayOf, weekdayName, type LocalDate } from "@/lib/dates";
import type { AppState } from "@/types";

export interface WeeklyReview {
  weekStart: LocalDate;
  weekEnd: LocalDate;
  completed: number;
  missed: number;
  /** Completed / decided, 0-100 with one decimal. */
  rate: number;
  prevRate: number | null;
  /** Change in points against the week before, null when either week had nothing decided. */
  delta: number | null;
  greenDays: number;
  redDays: number;
  /** The day with the most misses (at least one), or null. */
  hardestDay: LocalDate | null;
  /** The day with the most completions and no misses, or null. */
  bestDay: LocalDate | null;
  /** The activity missed most often (at least one miss), or null. */
  topMissed: { title: string; count: number } | null;
  headline: string;
  /** One concrete suggestion, or null. */
  tip: string | null;
}

/**
 * The last full week, reviewed automatically from records (nothing is stored, nothing to fill in).
 * Returns null when that week had no decided activities, so there is nothing honest to say.
 */
export function weeklyReview(state: AppState, today: LocalDate, nowMs: number, weekStart: 0 | 1 | 6 = 1): WeeklyReview | null {
  const thisWeek = startOfWeek(today, weekStart);
  const from = addDays(thisWeek, -7);
  const to = addDays(thisWeek, -1);
  const cur = activityInsights(state, from, to, nowMs, weekStart);
  if (cur.completed + cur.missed === 0) return null;
  const prev = activityInsights(state, addDays(from, -7), addDays(from, -1), nowMs, weekStart);
  const rate = cur.rate ?? 0;
  const delta = cur.rate !== null && prev.rate !== null ? Math.round((cur.rate - prev.rate) * 10) / 10 : null;

  let greenDays = 0;
  let redDays = 0;
  for (const d of eachDay(from, to)) {
    const s = state.daily[d]?.status;
    if (s === "green") greenDays++;
    else if (s === "red") redDays++;
  }

  let hardest: { d: LocalDate; n: number } | null = null;
  let best: { d: LocalDate; n: number } | null = null;
  for (const d of cur.days) {
    if (d.missed > 0 && (!hardest || d.missed > hardest.n)) hardest = { d: d.date, n: d.missed };
    if (d.missed === 0 && d.completed > 0 && (!best || d.completed > best.n)) best = { d: d.date, n: d.completed };
  }

  const done = new Set(state.completions.map((c) => c.occurrenceId));
  const rest = new Set(state.profile.restDays.map((r) => r.date));
  const missedBy = new Map<string, number>();
  for (const o of state.occurrences) {
    if (o.date < from || o.date > to || o.state === "cancelled" || o.state === "rescheduled" || done.has(o.id) || rest.has(o.date) || nowMs <= deadlineMs(o)) continue;
    const key = o.title.trim();
    missedBy.set(key, (missedBy.get(key) ?? 0) + 1);
  }
  const top = [...missedBy.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const topMissed = top ? { title: top[0], count: top[1] } : null;

  const headline =
    cur.missed === 0
      ? `A clean week: all ${cur.completed} done.`
      : `${cur.completed} of ${cur.completed + cur.missed} done (${Math.round(rate)}%)` + (delta === null || delta === 0 ? "." : delta > 0 ? `, up ${Math.abs(delta)} points on the week before.` : `, down ${Math.abs(delta)} points on the week before.`);

  let tip: string | null = null;
  if (topMissed && topMissed.count >= 2) tip = `“${topMissed.title}” was missed ${topMissed.count} times. Try an earlier time or a shorter version.`;
  else if (hardest) tip = `${weekdayName(weekdayOf(hardest.d))} was the hardest day. Plan a lighter one there.`;
  else if (cur.missed === 0 && best) tip = `${weekdayName(weekdayOf(best.d))} went best. Keep that rhythm.`;

  return { weekStart: from, weekEnd: to, completed: cur.completed, missed: cur.missed, rate, prevRate: prev.rate, delta, greenDays, redDays, hardestDay: hardest?.d ?? null, bestDay: best?.d ?? null, topMissed, headline, tip };
}
