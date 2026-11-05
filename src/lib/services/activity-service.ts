import { deadlineMs, recurrenceDates } from "@/features/activities/schedule";
import { addDays, diffDays, localDateOf, type LocalDate } from "@/lib/dates";
import {
  activityInputSchema,
  activityPatchSchema,
  rescheduleSchema,
  type ActivityInput,
  type ActivityPatch,
  type RescheduleInput,
} from "@/lib/validation/schemas";
import type { ActivitySeries, AppState, Completion, CompletionMethod, Occurrence } from "@/types";
import { audit, fail, iso, zodFields, type Ctx, type Result } from "./common";
import { settleSnapshots } from "./consistency-service";

/** How far ahead occurrences are materialised. Never unbounded. */
export const DEFAULT_HORIZON_DAYS = 60;
export const MAX_HORIZON_DAYS = 400;

export type EditScope = "occurrence" | "future" | "series";

const today = (s: AppState, ctx: Ctx) => localDateOf(ctx.nowMs, s.profile.timezone);

/** An occurrence is locked once it has history: completed, cancelled, moved, or past its deadline. */
export function isLocked(o: Occurrence, ctx: Pick<Ctx, "nowMs">): boolean {
  return o.state !== "scheduled" || ctx.nowMs > deadlineMs(o);
}

function snapshot(series: ActivitySeries, date: LocalDate, ctx: Ctx): Occurrence {
  const t = iso(ctx);
  return {
    id: ctx.uid(),
    seriesId: series.id,
    sourceDate: date,
    date,
    startTime: series.startTime,
    endTime: series.endTime,
    title: series.title,
    description: series.description,
    location: series.location,
    priority: series.priority,
    required: series.required,
    goalId: series.goalId,
    reminderMinutes: series.reminderMinutes,
    timezone: series.timezone,
    state: "scheduled",
    rescheduledFromId: null,
    rescheduledToId: null,
    cancelledAt: null,
    cancelReason: null,
    createdAt: t,
    updatedAt: t,
  };
}

/**
 * Materialise missing occurrences for one series up to `through` (idempotent).
 * Generation resumes after the last generated slot, so gaps (app not opened for days) are
 * back-filled honestly: those days exist and can be evaluated.
 */
function materializeSeries(state: AppState, series: ActivitySeries, through: LocalDate, ctx: Ctx, fromOverride?: LocalDate): AppState {
  const existing = state.occurrences.filter((o) => o.seriesId === series.id && o.sourceDate);
  const have = new Set(existing.map((o) => o.sourceDate as string));
  let from = series.startDate;
  if (fromOverride) {
    from = fromOverride > from ? fromOverride : from;
  } else if (existing.length) {
    const last = existing.reduce((m, o) => (o.sourceDate! > m ? o.sourceDate! : m), "0000-00-00");
    from = addDays(last, 1) > from ? addDays(last, 1) : from;
  }
  if (from > through) return state;
  const dates = recurrenceDates(series.startDate, series.recurrence, from, through).filter((d) => !have.has(d));
  if (!dates.length) return state;
  return { ...state, occurrences: [...state.occurrences, ...dates.map((d) => snapshot(series, d, ctx))] };
}

/** Make sure every series has occurrences through `through` (capped). */
export function ensureHorizon(state: AppState, ctx: Ctx, through?: LocalDate): AppState {
  const t = today(state, ctx);
  const cap = addDays(t, MAX_HORIZON_DAYS);
  let target = through ?? addDays(t, DEFAULT_HORIZON_DAYS);
  if (target > cap) target = cap;
  if (target < t) target = t;
  let next = state;
  for (const s of state.series) {
    if (s.recurrence.freq === "none" && next.occurrences.some((o) => o.seriesId === s.id && o.sourceDate)) continue;
    next = materializeSeries(next, s, target, ctx);
  }
  return next;
}

// ------------------------------------------------------------------ create

export function createActivity(state: AppState, raw: ActivityInput, ctx: Ctx): Result<{ series: ActivitySeries }> {
  const parsed = activityInputSchema.safeParse(raw);
  if (!parsed.success) return fail("VALIDATION", "Please fix the highlighted fields.", zodFields(parsed.error));
  const v = parsed.data;
  const tz = state.profile.timezone;

  // New commitments must still be achievable: refuse ones in the past, otherwise "adding" a past
  // required activity would instantly (and unfairly) redden a day or invent history.
  if (v.startDate < today(state, ctx)) {
    return fail("VALIDATION", "Choose today or a future date.", { startDate: "Date is in the past" });
  }
  if (v.goalId && !state.goals.some((g) => g.id === v.goalId && g.status !== "archived")) {
    return fail("NOT_FOUND", "The linked goal no longer exists.", { goalId: "Goal not found" });
  }

  const t = iso(ctx);
  const series: ActivitySeries = {
    id: ctx.uid(),
    title: v.title,
    description: v.description,
    startDate: v.startDate,
    startTime: v.startTime,
    endTime: v.endTime,
    location: v.location,
    priority: v.priority,
    required: v.required,
    recurrence: v.recurrence,
    goalId: v.goalId,
    reminderMinutes: v.reminderMinutes,
    timezone: tz,
    createdAt: t,
    updatedAt: t,
  };
  let next: AppState = { ...state, series: [...state.series, series] };
  const horizon = addDays(today(next, ctx), DEFAULT_HORIZON_DAYS);
  const before = next.occurrences.length;
  next = materializeSeries(next, series, horizon < v.startDate ? v.startDate : horizon, ctx);
  // Today's slot may already be over; never create a slot that is "missed on arrival".
  const stale = new Set(next.occurrences.slice(before).filter((o) => ctx.nowMs > deadlineMs(o)).map((o) => o.id));
  if (stale.size) next = { ...next, occurrences: next.occurrences.filter((o) => !stale.has(o.id)) };
  if (next.occurrences.length === before) {
    return fail("VALIDATION", "That time has already passed. Choose a time that's still ahead.", { startTime: "Already over" });
  }
  next = audit(next, ctx, "activity.created", "activity_series", series.id, { title: series.title, recurrence: series.recurrence.freq });
  return { ok: true, state: next, series };
}

// ------------------------------------------------------------------ complete

export function completeOccurrence(
  state: AppState,
  occurrenceId: string,
  opts: { method?: CompletionMethod; note?: string; asCorrection?: boolean; idempotencyKey?: string | null },
  ctx: Ctx,
): Result<{ completion: Completion; duplicate: boolean }> {
  const occ = state.occurrences.find((o) => o.id === occurrenceId);
  if (!occ) return fail("NOT_FOUND", "That activity no longer exists.");

  const existing = state.completions.find((c) => c.occurrenceId === occurrenceId);
  if (existing) return { ok: true, state, completion: existing, duplicate: true }; // idempotent
  if (opts.idempotencyKey) {
    const byKey = state.completions.find((c) => c.idempotencyKey === opts.idempotencyKey);
    if (byKey) return { ok: true, state, completion: byKey, duplicate: true };
  }
  if (occ.state === "cancelled") return fail("INVALID_STATE", "This activity was cancelled.");
  if (occ.state === "rescheduled") return fail("INVALID_STATE", "This activity was rescheduled. Complete the new one instead.");

  const late = ctx.nowMs > deadlineMs(occ);
  if (late && !opts.asCorrection) {
    return fail("LATE", "The deadline has passed. You can still record it as a correction, which stays visible in your history.");
  }
  if (late && (!opts.note || opts.note.trim().length < 3)) {
    return fail("VALIDATION", "Add a short reason for this correction.", { note: "A reason is required" });
  }

  const completion: Completion = {
    id: ctx.uid(),
    occurrenceId,
    completedAt: iso(ctx),
    method: late ? "correction" : opts.method ?? "manual",
    note: opts.note?.trim() || null,
    isCorrection: late,
    idempotencyKey: opts.idempotencyKey ?? null,
  };
  let next: AppState = {
    ...state,
    completions: [...state.completions, completion],
    occurrences: state.occurrences.map((o) => (o.id === occurrenceId ? { ...o, state: "completed", updatedAt: iso(ctx) } : o)),
  };
  next = audit(next, ctx, late ? "activity.completed_correction" : "activity.completed", "activity_occurrence", occurrenceId, {
    method: completion.method,
    note: completion.note,
  });
  next = settleSnapshots(next, ctx, [occ.date]);
  return { ok: true, state: next, completion, duplicate: false };
}

export function undoCompletion(state: AppState, occurrenceId: string, ctx: Ctx): Result<object> {
  const c = state.completions.find((x) => x.occurrenceId === occurrenceId);
  const occ = state.occurrences.find((o) => o.id === occurrenceId);
  if (!c || !occ) return fail("NOT_FOUND", "There's no completion to undo.");
  let next: AppState = {
    ...state,
    completions: state.completions.filter((x) => x.id !== c.id),
    occurrences: state.occurrences.map((o) => (o.id === occurrenceId ? { ...o, state: "scheduled", updatedAt: iso(ctx) } : o)),
  };
  next = audit(next, ctx, "activity.completion_undone", "activity_occurrence", occurrenceId, { wasCorrection: c.isCorrection, completedAt: c.completedAt });
  next = settleSnapshots(next, ctx, [occ.date]);
  return { ok: true, state: next };
}

// ------------------------------------------------------------------ edit

const FIELD_KEYS = ["title", "description", "startTime", "endTime", "location", "priority", "required", "goalId", "reminderMinutes"] as const;

function applyFields<T extends object>(target: T, patch: ActivityPatch): T {
  const out = { ...target } as Record<string, unknown>;
  for (const k of FIELD_KEYS) if (patch[k] !== undefined) out[k] = patch[k];
  return out as T;
}

export function updateActivity(
  state: AppState,
  occurrenceId: string,
  scope: EditScope,
  rawPatch: ActivityPatch,
  ctx: Ctx,
): Result<object> {
  const parsed = activityPatchSchema.safeParse(rawPatch);
  if (!parsed.success) return fail("VALIDATION", "Please fix the highlighted fields.", zodFields(parsed.error));
  const patch = parsed.data;
  const occ = state.occurrences.find((o) => o.id === occurrenceId);
  if (!occ) return fail("NOT_FOUND", "That activity no longer exists.");
  const series = state.series.find((s) => s.id === occ.seriesId);
  if (!series) return fail("NOT_FOUND", "The series for this activity no longer exists.");

  const merged = { ...occ, ...patch };
  if (merged.endTime && merged.startTime >= merged.endTime) return fail("VALIDATION", "End time must be after the start time.", { endTime: "End time must be after the start time" });
  if (isLocked(occ, ctx)) {
    return fail("LOCKED", "This activity is already in the past or finished, so its history is protected. Use a correction on the Chain page if something is wrong.");
  }
  if (patch.goalId && !state.goals.some((g) => g.id === patch.goalId && g.status !== "archived")) {
    return fail("NOT_FOUND", "The linked goal no longer exists.", { goalId: "Goal not found" });
  }
  const t = iso(ctx);

  if (scope === "occurrence") {
    let next: AppState = {
      ...state,
      occurrences: state.occurrences.map((o) => (o.id === occ.id ? { ...applyFields(o, patch), updatedAt: t } : o)),
    };
    next = audit(next, ctx, "activity.updated", "activity_occurrence", occ.id, { scope, fields: Object.keys(patch) });
    return { ok: true, state: setAffected(next, ctx, [occ.date]) };
  }

  const isFirst = occ.date <= series.startDate;
  const recurrenceChanged = patch.recurrence !== undefined && JSON.stringify(patch.recurrence) !== JSON.stringify(series.recurrence);
  const unlockedFuture = (o: Occurrence) =>
    o.seriesId === series.id && !isLocked(o, ctx) && o.date >= (scope === "series" ? "0000-00-00" : occ.date);

  if (scope === "series" || isFirst) {
    const newSeries: ActivitySeries = { ...applyFields(series, patch), recurrence: patch.recurrence ?? series.recurrence, updatedAt: t };
    let next: AppState = { ...state, series: state.series.map((s) => (s.id === series.id ? newSeries : s)) };
    if (recurrenceChanged) {
      // Replace untouched future slots with ones generated from the new rule.
      next = {
        ...next,
        occurrences: next.occurrences.filter((o) => !(unlockedFuture(o) && o.rescheduledFromId === null)),
      };
      const from = occ.date > today(next, ctx) ? today(next, ctx) : occ.date;
      next = materializeSeries(next, newSeries, addDays(today(next, ctx), DEFAULT_HORIZON_DAYS), ctx, from);
    } else {
      next = { ...next, occurrences: next.occurrences.map((o) => (unlockedFuture(o) ? { ...applyFields(o, patch), updatedAt: t } : o)) };
    }
    next = audit(next, ctx, "activity.updated", "activity_series", series.id, { scope, fields: Object.keys(patch) });
    return { ok: true, state: setAffected(next, ctx, [occ.date]) };
  }

  // scope === "future": split the series at this occurrence.
  const newId = ctx.uid();
  const rule = patch.recurrence ?? series.recurrence;
  const newSeries: ActivitySeries = {
    ...applyFields(series, patch),
    id: newId,
    startDate: occ.date,
    recurrence: rule,
    createdAt: t,
    updatedAt: t,
  };
  const closedOld: ActivitySeries = {
    ...series,
    recurrence: { ...series.recurrence, until: addDays(occ.date, -1) },
    updatedAt: t,
  };
  let next: AppState = {
    ...state,
    series: [...state.series.map((s) => (s.id === series.id ? closedOld : s)), newSeries],
    occurrences: state.occurrences.filter((o) => !(unlockedFuture(o) && o.rescheduledFromId === null)),
  };
  const splitHorizon = addDays(today(next, ctx), DEFAULT_HORIZON_DAYS);
  next = materializeSeries(next, newSeries, splitHorizon > occ.date ? splitHorizon : occ.date, ctx, occ.date);
  next = audit(next, ctx, "activity.series_split", "activity_series", series.id, { newSeriesId: newId, from: occ.date });
  return { ok: true, state: setAffected(next, ctx, [occ.date]) };
}

function setAffected(state: AppState, ctx: Ctx, dates: LocalDate[]): AppState {
  return settleSnapshots(state, ctx, dates);
}

// ------------------------------------------------------------------ reschedule / cancel

export function rescheduleOccurrence(state: AppState, occurrenceId: string, raw: RescheduleInput, ctx: Ctx): Result<{ occurrence: Occurrence }> {
  const parsed = rescheduleSchema.safeParse(raw);
  if (!parsed.success) return fail("VALIDATION", "Please fix the highlighted fields.", zodFields(parsed.error));
  const v = parsed.data;
  const occ = state.occurrences.find((o) => o.id === occurrenceId);
  if (!occ) return fail("NOT_FOUND", "That activity no longer exists.");
  if (isLocked(occ, ctx)) return fail("LOCKED", "Only activities that haven't finished can be rescheduled. History stays intact.");

  const probe = { date: v.date, endTime: v.endTime, timezone: occ.timezone };
  if (ctx.nowMs > deadlineMs(probe)) return fail("VALIDATION", "The new time has already passed.", { date: "Choose a time that's still ahead" });
  if (v.date === occ.date && v.startTime === occ.startTime && v.endTime === occ.endTime) {
    return fail("VALIDATION", "That's the same time as before.", { date: "Pick a different time" });
  }

  const t = iso(ctx);
  const copy: Occurrence = {
    ...occ,
    id: ctx.uid(),
    sourceDate: null,
    date: v.date,
    startTime: v.startTime,
    endTime: v.endTime,
    state: "scheduled",
    rescheduledFromId: occ.id,
    rescheduledToId: null,
    cancelledAt: null,
    cancelReason: null,
    createdAt: t,
    updatedAt: t,
  };
  let next: AppState = {
    ...state,
    occurrences: [
      ...state.occurrences.map((o) => (o.id === occ.id ? { ...o, state: "rescheduled" as const, rescheduledToId: copy.id, updatedAt: t } : o)),
      copy,
    ],
  };
  next = audit(next, ctx, "activity.rescheduled", "activity_occurrence", occ.id, {
    from: { date: occ.date, start: occ.startTime, end: occ.endTime },
    to: { date: v.date, start: v.startTime, end: v.endTime },
    reason: v.reason ?? null,
    newOccurrenceId: copy.id,
  });
  next = setAffected(next, ctx, [occ.date, v.date]);
  return { ok: true, state: next, occurrence: copy };
}

export function cancelOccurrence(state: AppState, occurrenceId: string, scope: EditScope, reason: string, ctx: Ctx): Result<{ cancelled: number }> {
  const occ = state.occurrences.find((o) => o.id === occurrenceId);
  if (!occ) return fail("NOT_FOUND", "That activity no longer exists.");
  if (isLocked(occ, ctx)) return fail("LOCKED", "Finished or past activities can't be cancelled. Their history is protected.");
  const t = iso(ctx);
  const series = state.series.find((s) => s.id === occ.seriesId);

  const inScope = (o: Occurrence) =>
    o.id === occ.id || (scope !== "occurrence" && o.seriesId === occ.seriesId && !isLocked(o, ctx) && (scope === "series" || o.date >= occ.date));
  const ids = new Set(state.occurrences.filter(inScope).map((o) => o.id));

  let next: AppState = {
    ...state,
    occurrences: state.occurrences.map((o) => (ids.has(o.id) ? { ...o, state: "cancelled" as const, cancelledAt: t, cancelReason: reason.trim() || null, updatedAt: t } : o)),
  };
  if (series && scope !== "occurrence") {
    const earliest = state.occurrences.filter((o) => ids.has(o.id)).reduce((m, o) => (o.date < m ? o.date : m), occ.date);
    next = { ...next, series: next.series.map((s) => (s.id === series.id ? { ...s, recurrence: { ...s.recurrence, until: addDays(earliest, -1) }, updatedAt: t } : s)) };
  }
  for (const id of ids) next = audit(next, ctx, "activity.cancelled", "activity_occurrence", id, { scope, reason: reason.trim() || null });
  next = setAffected(next, ctx, state.occurrences.filter((o) => ids.has(o.id)).map((o) => o.date));
  return { ok: true, state: next, cancelled: ids.size };
}

// ------------------------------------------------------------------ queries

export function occurrencesOn(state: AppState, date: LocalDate): Occurrence[] {
  return state.occurrences.filter((o) => o.date === date).sort((a, b) => a.startTime.localeCompare(b.startTime) || a.title.localeCompare(b.title));
}

export function occurrencesBetween(state: AppState, from: LocalDate, to: LocalDate): Occurrence[] {
  return state.occurrences
    .filter((o) => o.date >= from && o.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.title.localeCompare(b.title));
}

export function completionOf(state: AppState, occurrenceId: string): Completion | undefined {
  return state.completions.find((c) => c.occurrenceId === occurrenceId);
}

/** The current in-progress occurrence, else the next upcoming one (today or later). */
export function nextActivity(state: AppState, nowMs: number): Occurrence | null {
  const todayStr = localDateOf(nowMs, state.profile.timezone);
  const done = new Set(state.completions.map((c) => c.occurrenceId));
  const open = state.occurrences
    .filter((o) => o.state === "scheduled" && !done.has(o.id) && o.date >= todayStr && nowMs <= deadlineMs(o))
    .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
  return open[0] ?? null;
}

export function daysUntil(state: AppState, nowMs: number, date: LocalDate): number {
  return diffDays(localDateOf(nowMs, state.profile.timezone), date);
}
