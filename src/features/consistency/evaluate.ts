import { deadlineMs } from "@/features/activities/schedule";
import { formatTime, localDateOf, type LocalDate } from "@/lib/dates";
import type { Completion, DayEvaluation, DayItem, Occurrence } from "@/types";

/** Bump when the evaluation rules change; stored with every snapshot for auditability. */
export const ENGINE_VERSION = 1;

/**
 * Evaluate one calendar day (pure & deterministic).
 *
 * Rules
 *  1. FUTURE: date is after today in the user's timezone. Never red.
 *  2. Eligible = required occurrences that are not cancelled and not rescheduled-away.
 *     (A rescheduled copy is its own occurrence on its new date.)
 *  3. An eligible occurrence is: completed (has completion; late ones only count when
 *     recorded as an audited correction), missed (deadline passed, no counting completion),
 *     otherwise pending.
 *  4. RED if any missed (beats pending). GREEN if all completed. PENDING if any pending.
 *     NEUTRAL if there is nothing eligible.
 */
export function evaluateDay(args: {
  date: LocalDate;
  occurrences: Occurrence[];
  completions: Completion[];
  nowMs: number;
  userTimezone: string;
  /** Set when this date was declared a rest day in advance: it then counts as neutral. */
  restDay?: { reason: string } | null;
}): DayEvaluation {
  const { date, occurrences, completions, nowMs, userTimezone, restDay } = args;
  const today = localDateOf(nowMs, userTimezone);
  const byOcc = new Map(completions.map((c) => [c.occurrenceId, c]));

  const eligible = occurrences.filter((o) => o.date === date && o.required && o.state !== "cancelled" && o.state !== "rescheduled");

  const items: DayItem[] = [];
  for (const o of eligible) {
    const c = byOcc.get(o.id);
    const deadline = deadlineMs(o);
    let outcome: DayItem["outcome"];
    if (c) {
      if (c.isCorrection) outcome = "corrected";
      else if (Date.parse(c.completedAt) <= deadline) outcome = "completed";
      else outcome = "missed"; // defensive: an un-audited late completion never rescues a day
    } else if (nowMs > deadline) outcome = "missed";
    else outcome = "pending";
    items.push({ occurrenceId: o.id, title: o.title, startTime: o.startTime, endTime: o.endTime, outcome });
  }
  items.sort((a, b) => a.startTime.localeCompare(b.startTime));

  const completed = items.filter((i) => i.outcome === "completed" || i.outcome === "corrected").length;
  const missed = items.filter((i) => i.outcome === "missed").length;
  const pending = items.filter((i) => i.outcome === "pending").length;
  const base = { date, requiredTotal: items.length, completed, missed, pending, items, engineVersion: ENGINE_VERSION };

  if (date > today) {
    return { ...base, status: "future", reasons: [restDay ? "You planned this as a rest day." : "This day hasn't happened yet."] };
  }
  if (restDay) {
    // Declared in advance, so it cannot hide a miss. Neutral: it neither extends nor breaks the chain.
    return { ...base, status: "neutral", reasons: [`Rest day (${restDay.reason}). Required activities don't count today, so your chain is safe.`] };
  }
  if (items.length === 0) {
    return { ...base, status: "neutral", reasons: ["No required activities were scheduled. Neutral days neither extend nor break your chain."] };
  }
  if (missed > 0) {
    const reasons = items
      .filter((i) => i.outcome === "missed")
      .map((i) => {
        const when = i.endTime ? `its end time (${formatTime(i.endTime)})` : "the end of the day";
        return `“${i.title}” was required and wasn't completed by ${when}.`;
      });
    return { ...base, status: "red", reasons };
  }
  if (pending > 0) {
    return {
      ...base,
      status: "pending",
      reasons: [`${pending} required ${pending === 1 ? "activity is" : "activities are"} still open.`],
    };
  }
  const corrected = items.filter((i) => i.outcome === "corrected").length;
  return {
    ...base,
    status: "green",
    reasons: [
      `All ${items.length} required ${items.length === 1 ? "activity was" : "activities were"} completed.` +
        (corrected ? ` ${corrected} recorded as an audited correction.` : ""),
    ],
  };
}

/** A day whose result can no longer change by the passage of time alone. */
export function isFinal(e: DayEvaluation): boolean {
  return e.status !== "future" && e.status !== "pending";
}
