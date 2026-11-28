import { deadlineMs } from "@/features/activities/schedule";
import { REST_DAYS_PER_MONTH, REST_REASONS, restDayOn, restDaysInMonth } from "@/features/rest-days/rest";
import { isValidLocalDate, localDateOf, monthName, parseDate, type LocalDate } from "@/lib/dates";
import type { AppState, RestDay, RestReason } from "@/types";
import { audit, fail, iso, type Ctx, type Result } from "./common";
import { settleSnapshots } from "./consistency-service";

/**
 * Declare a day as a rest day, in advance. The rules keep the chain honest: it can never be used to erase a miss.
 *  - today or a later day only (a past day is history);
 *  - for today, only while no required activity is decided yet (completed, or past its deadline without completion);
 *  - at most REST_DAYS_PER_MONTH per calendar month;
 *  - one per date.
 */
export function declareRestDay(state: AppState, raw: { date: string; reason: RestReason; note?: string }, ctx: Ctx): Result<{ restDay: RestDay }> {
  const date = raw.date as LocalDate;
  if (!isValidLocalDate(date)) return fail("VALIDATION", "Choose a valid date.", { date: "Not a date" });
  if (!REST_REASONS.includes(raw.reason)) return fail("VALIDATION", "Choose a reason.", { reason: "Pick one" });
  const today = localDateOf(ctx.nowMs, state.profile.timezone);
  if (date < today) return fail("LOCKED", "Past days can't be rest days. Their results stay as they were.");
  if (restDayOn(state.profile.restDays, date)) return fail("CONFLICT", "That day is already a rest day.");

  const used = restDaysInMonth(state.profile.restDays, date);
  if (used >= REST_DAYS_PER_MONTH) {
    return fail("LIMIT", `You've used your ${REST_DAYS_PER_MONTH} rest days for ${monthName(parseDate(date).m)}. Rest days are for real breaks, not for skipping.`);
  }

  if (date === today) {
    const done = new Set(state.completions.map((c) => c.occurrenceId));
    const decided = state.occurrences.some((o) => o.date === today && o.required && o.state !== "cancelled" && o.state !== "rescheduled" && (done.has(o.id) || ctx.nowMs > deadlineMs(o)));
    if (decided) return fail("LOCKED", "Today already has a required activity that is done or missed, so it can't become a rest day. Pick tomorrow, or a later day.");
  }

  const restDay: RestDay = { date, reason: raw.reason, note: (raw.note ?? "").trim().slice(0, 200), createdAt: iso(ctx) };
  let next: AppState = { ...state, profile: { ...state.profile, restDays: [...state.profile.restDays, restDay].sort((a, b) => a.date.localeCompare(b.date)) } };
  next = audit(next, ctx, "rest_day.declared", "profile", date, { reason: restDay.reason });
  next = settleSnapshots(next, ctx, [date]);
  return { ok: true, state: next, restDay };
}

/** Take a rest day back. Only today or later: once the day is over, it stays as it was. */
export function cancelRestDay(state: AppState, date: string, ctx: Ctx): Result<object> {
  const today = localDateOf(ctx.nowMs, state.profile.timezone);
  if (!restDayOn(state.profile.restDays, date)) return fail("NOT_FOUND", "That day isn't a rest day.");
  if (date < today) return fail("LOCKED", "Past rest days stay in your history.");
  let next: AppState = { ...state, profile: { ...state.profile, restDays: state.profile.restDays.filter((r) => r.date !== date) } };
  next = audit(next, ctx, "rest_day.cancelled", "profile", date, {});
  next = settleSnapshots(next, ctx, [date]);
  return { ok: true, state: next };
}
