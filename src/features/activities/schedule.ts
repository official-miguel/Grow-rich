import {
  addDays,
  addMonthsClamped,
  diffDays,
  parseDate,
  startOfWeek,
  weekdayOf,
  zonedToUtc,
  type LocalDate,
} from "@/lib/dates";
import type { DisplayStatus, Occurrence, Recurrence } from "@/types";

/** Hard cap so a bad recurrence can never generate unbounded rows. */
export const MAX_OCCURRENCES_PER_CALL = 800;

export const NO_RECURRENCE: Recurrence = { freq: "none", interval: 1, weekdays: [], until: null };

/**
 * Dates on which `rule` fires, within [from, to] (inclusive), anchored at `start`.
 * Pure and deterministic. Always bounded by `to` and MAX_OCCURRENCES_PER_CALL.
 */
export function recurrenceDates(start: LocalDate, rule: Recurrence, from: LocalDate, to: LocalDate): LocalDate[] {
  const limit = rule.until && rule.until < to ? rule.until : to;
  const lo = from > start ? from : start;
  if (lo > limit) return [];
  const out: LocalDate[] = [];
  const interval = Math.max(1, Math.floor(rule.interval || 1));
  const push = (d: LocalDate) => {
    if (d >= lo && d <= limit && out.length < MAX_OCCURRENCES_PER_CALL) out.push(d);
  };

  switch (rule.freq) {
    case "none":
      push(start);
      break;
    case "daily": {
      const offset = Math.max(0, diffDays(start, lo));
      const first = addDays(start, Math.ceil(offset / interval) * interval);
      for (let d = first; d <= limit && out.length < MAX_OCCURRENCES_PER_CALL; d = addDays(d, interval)) push(d);
      break;
    }
    case "weekly": {
      const days = rule.weekdays.length ? [...rule.weekdays].sort((a, b) => a - b) : [weekdayOf(start)];
      // Weeks are anchored to the week containing `start` (Monday-based for stable arithmetic).
      const anchorWeek = startOfWeek(start, 1);
      const loWeek = startOfWeek(lo, 1);
      const weeksSince = Math.max(0, Math.floor(diffDays(anchorWeek, loWeek) / 7));
      let w = Math.floor(weeksSince / interval) * interval;
      for (; out.length < MAX_OCCURRENCES_PER_CALL; w += interval) {
        const weekStart = addDays(anchorWeek, w * 7);
        if (weekStart > limit) break;
        for (const wd of days) {
          const d = addDays(weekStart, (wd - 1 + 7) % 7);
          if (d >= start) push(d);
        }
      }
      break;
    }
    case "monthly": {
      const anchorDay = parseDate(start).d;
      for (let n = 0; out.length < MAX_OCCURRENCES_PER_CALL; n += interval) {
        const d = addMonthsClamped(start, n, anchorDay);
        if (d > limit) break;
        push(d);
      }
      break;
    }
  }
  return out.sort();
}

/**
 * Deadline policy (documented, explicit):
 *  - If an end time exists, the deadline is that end time on the occurrence date.
 *  - If NO end time exists, the deadline is the END OF THE LOCAL DAY (23:59:59.999)
 *    on the occurrence date, in the occurrence's own timezone.
 */
export function deadlineMs(o: Pick<Occurrence, "date" | "endTime" | "timezone">): number {
  if (o.endTime) return zonedToUtc(o.date, o.endTime, o.timezone, 0, 0);
  return zonedToUtc(addDays(o.date, 1), "00:00", o.timezone) - 1;
}

export function startMs(o: Pick<Occurrence, "date" | "startTime" | "timezone">): number {
  return zonedToUtc(o.date, o.startTime, o.timezone);
}

export function displayStatus(o: Occurrence, completed: boolean, nowMs: number): DisplayStatus {
  if (o.state === "cancelled") return "cancelled";
  if (o.state === "rescheduled") return "rescheduled";
  if (completed || o.state === "completed") return "completed";
  if (nowMs > deadlineMs(o)) return "missed";
  if (nowMs >= startMs(o)) return "in_progress";
  return "upcoming";
}

export const STATUS_LABEL: Record<DisplayStatus, string> = {
  upcoming: "Upcoming",
  in_progress: "In progress",
  completed: "Completed",
  missed: "Missed",
  rescheduled: "Rescheduled",
  cancelled: "Cancelled",
};

export function compareOccurrences(a: Occurrence, b: Occurrence): number {
  return a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.title.localeCompare(b.title);
}
