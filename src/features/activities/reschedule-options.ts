import { deadlineMs } from "@/features/activities/schedule";
import { addDays, localDateOf, localTimeOf, minutesBetween, weekdayName, weekdayOf, type LocalDate, type LocalTime } from "@/lib/dates";
import type { RescheduleInput } from "@/lib/validation/schemas";
import type { Occurrence } from "@/types";

/**
 * One-tap places to move an activity to. Pure and deterministic. Only options that are real are returned: a different
 * slot from the current one, still ahead of "now", and finishing on the same day it starts. The rules that protect
 * history (finished or past-deadline activities cannot move) stay in rescheduleOccurrence; this only suggests.
 */
export interface RescheduleOption {
  id: "hour" | "evening" | "tomorrow" | "week";
  /** Short label, e.g. "In 1 hour". */
  label: string;
  /** What it will be, e.g. "15:10" or "Tomorrow, same time". */
  detail: string;
  input: RescheduleInput;
}

const toMin = (t: LocalTime) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const fromMin = (m: number): LocalTime => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const roundUp5 = (m: number) => Math.ceil(m / 5) * 5;

export function rescheduleOptions(o: Occurrence, nowMs: number, tz: string): RescheduleOption[] {
  const today = localDateOf(nowMs, tz);
  const nowMin = toMin(localTimeOf(nowMs, tz));
  const length = o.endTime ? minutesBetween(o.startTime, o.endTime) : null;
  const out: RescheduleOption[] = [];

  const make = (id: RescheduleOption["id"], label: string, detail: string, date: LocalDate, start: LocalTime): void => {
    let end: LocalTime | null = null;
    if (length !== null) {
      const e = toMin(start) + length;
      if (e > 23 * 60 + 59) return; // would run past midnight
      end = fromMin(e);
    }
    if (date === o.date && start === o.startTime && end === o.endTime) return; // same as now
    if (nowMs > deadlineMs({ date, endTime: end, timezone: o.timezone })) return; // already over
    out.push({ id, label, detail, input: { date, startTime: start, endTime: end, reason: "Quick move" } });
  };

  // Later today (only for something that is today)
  if (o.date === today) {
    const h = roundUp5(nowMin + 60);
    if (h <= 23 * 60) make("hour", "In 1 hour", fromMin(h), today, fromMin(h));
    if (nowMin <= 17 * 60 + 30) make("evening", "This evening", "19:00", today, "19:00");
  }
  // Tomorrow, same time of day
  const tomorrow = addDays(today, 1);
  if (tomorrow !== o.date) make("tomorrow", "Tomorrow", "same time", tomorrow, o.startTime);
  // A week later than it is now, same weekday and time
  const week = addDays(o.date, 7);
  make("week", "Next week", `${weekdayName(weekdayOf(week), true)}, same time`, week, o.startTime);
  return out;
}
