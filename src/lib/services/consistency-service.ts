import { evaluateDay, isFinal, ENGINE_VERSION } from "@/features/consistency/evaluate";
import { computeChainStats, type ChainStats } from "@/features/consistency/streaks";
import { restDayOn } from "@/features/rest-days/rest";
import { eachDay, localDateOf, type LocalDate } from "@/lib/dates";
import type { AppState, DailySnapshot, DayEvaluation } from "@/types";
import { audit, iso, type Ctx } from "./common";

export function evaluateDate(state: AppState, date: LocalDate, nowMs: number): DayEvaluation {
  return evaluateDay({
    date,
    occurrences: state.occurrences.filter((o) => o.date === date),
    completions: state.completions,
    nowMs,
    userTimezone: state.profile.timezone,
    restDay: restDayOn(state.profile.restDays, date),
  });
}

export function evaluateRange(state: AppState, from: LocalDate, to: LocalDate, nowMs: number): DayEvaluation[] {
  // Index once instead of filtering per day.
  const byDate = new Map<string, typeof state.occurrences>();
  for (const o of state.occurrences) {
    const arr = byDate.get(o.date);
    if (arr) arr.push(o);
    else byDate.set(o.date, [o]);
  }
  return eachDay(from, to).map((date) =>
    evaluateDay({ date, occurrences: byDate.get(date) ?? [], completions: state.completions, nowMs, userTimezone: state.profile.timezone, restDay: restDayOn(state.profile.restDays, date) }),
  );
}

export function earliestOccurrenceDate(state: AppState): LocalDate | null {
  let min: string | null = null;
  for (const o of state.occurrences) if (!min || o.date < min) min = o.date;
  return min;
}

/** All days from the first commitment through today, for streak maths. */
export function chainStats(state: AppState, nowMs: number): ChainStats {
  const first = earliestOccurrenceDate(state);
  const today = localDateOf(nowMs, state.profile.timezone);
  if (!first || first > today) return computeChainStats([]);
  return computeChainStats(evaluateRange(state, first, today, nowMs).map((e) => ({ date: e.date, status: e.status })));
}

function sameResult(a: DayEvaluation, b: DailySnapshot): boolean {
  return (
    a.status === b.status &&
    a.completed === b.completed &&
    a.missed === b.missed &&
    a.requiredTotal === b.requiredTotal &&
    a.engineVersion === b.engineVersion
  );
}

/**
 * Persist the evaluation of final days (green/red/neutral with nothing open) so there is an auditable
 * record of what the chain said. If a re-evaluation differs from the stored snapshot (only possible
 * through an audited correction/undo), the revision number increments and the change is logged.
 * Returns the same state object if nothing changed.
 */
export function settleSnapshots(state: AppState, ctx: Ctx, dates?: LocalDate[]): AppState {
  const today = localDateOf(ctx.nowMs, state.profile.timezone);
  const first = earliestOccurrenceDate(state);
  if (!first) return state;
  const targets = dates ?? eachDay(first, today);
  let next = state;
  let daily = state.daily;
  for (const date of targets) {
    if (date > today) continue;
    const ev = evaluateDate(next, date, ctx.nowMs);
    const prev = daily[date];
    if (!isFinal(ev)) {
      continue;
    }
    // A neutral day with no history needs no snapshot.
    if (ev.status === "neutral" && !prev) continue;
    if (prev && sameResult(ev, prev)) continue;
    const snap: DailySnapshot = { ...ev, evaluatedAt: iso(ctx), revision: prev ? prev.revision + 1 : 1 };
    daily = { ...daily, [date]: snap };
    next = { ...next, daily };
    if (prev) {
      next = audit(next, ctx, "consistency.revised", "daily_consistency", date, {
        from: prev.status,
        to: ev.status,
        revision: snap.revision,
        engineVersion: ENGINE_VERSION,
      });
      daily = next.daily;
    }
  }
  return next === state ? state : { ...next, daily };
}
