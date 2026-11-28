import { isValidLocalDate, type LocalDate } from "@/lib/dates";
import type { RestDay, RestReason } from "@/types";

/**
 * Declared rest days: a day you say IN ADVANCE that you are not holding yourself to (rest, sick, travel). Its required
 * activities don't count, so the chain neither grows nor breaks: the same as a day with nothing required. They can never
 * erase a miss: a past day cannot be declared, and today can only be declared while nothing required is decided yet.
 */
export const REST_DAYS_PER_MONTH = 2;
export const REST_REASONS: RestReason[] = ["rest", "sick", "travel", "other"];
export const REST_LABEL: Record<RestReason, string> = { rest: "Rest", sick: "Sick", travel: "Travel", other: "Other" };

export function restDayOn(days: RestDay[], date: LocalDate): RestDay | null {
  return days.find((r) => r.date === date) ?? null;
}

/** How many rest days are declared in the calendar month of `date` (YYYY-MM). */
export function restDaysInMonth(days: RestDay[], date: LocalDate): number {
  const ym = date.slice(0, 7);
  return days.filter((r) => r.date.slice(0, 7) === ym).length;
}

/** What is left in the month of `date`. */
export function restDaysLeft(days: RestDay[], date: LocalDate): number {
  return Math.max(0, REST_DAYS_PER_MONTH - restDaysInMonth(days, date));
}

/** Keeps only well-formed entries (the list also arrives from the cloud, so it is never trusted as is), one per date, sorted. */
export function sanitizeRestDays(input: unknown): RestDay[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: RestDay[] = [];
  for (const r of input) {
    if (!r || typeof r !== "object") continue;
    const { date, reason, note, createdAt } = r as Record<string, unknown>;
    if (typeof date !== "string" || !isValidLocalDate(date) || seen.has(date)) continue;
    seen.add(date);
    out.push({
      date,
      reason: REST_REASONS.includes(reason as RestReason) ? (reason as RestReason) : "rest",
      note: typeof note === "string" ? note.slice(0, 200) : "",
      createdAt: typeof createdAt === "string" ? createdAt : "",
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
