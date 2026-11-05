import { personalProgress } from "@/features/personal-goals/progress";
import { localDateOf } from "@/lib/dates";
import { personalGoalSchema, type PersonalGoalInput } from "@/lib/validation/schemas";
import type { AppState, Goal, GoalEvent, GoalMilestone, GoalStatus, ProgressEntry } from "@/types";
import { audit, fail, iso, zodFields, type Ctx, type Result } from "./common";

const ev = (ctx: Ctx, type: GoalEvent["type"], extra: Partial<GoalEvent> = {}): GoalEvent => ({ id: ctx.uid(), at: iso(ctx), type, ...extra });

export function createPersonalGoal(state: AppState, raw: PersonalGoalInput, ctx: Ctx): Result<{ goal: Goal }> {
  const parsed = personalGoalSchema.safeParse(raw);
  if (!parsed.success) return fail("VALIDATION", "Please fix the highlighted fields.", zodFields(parsed.error));
  const v = parsed.data;
  const t = iso(ctx);
  const milestones: GoalMilestone[] =
    v.measurement === "milestone" ? v.milestones.map((title, i) => ({ id: ctx.uid(), title, doneAt: null, position: i })) : [];
  const goal: Goal = {
    id: ctx.uid(),
    kind: "personal",
    title: v.title,
    description: v.description,
    category: v.category,
    priority: v.priority,
    deadline: v.deadline,
    status: "active",
    icon: v.icon,
    createdAt: t,
    updatedAt: t,
    completedAt: null,
    lastSelectedAt: null,
    events: [ev(ctx, "created")],
    measurement: v.measurement,
    targetValue: v.measurement === "quantity" || v.measurement === "duration" ? v.targetValue : v.measurement === "completion" ? 1 : undefined,
    unit: v.measurement === "quantity" ? v.unit : v.measurement === "duration" ? "min" : undefined,
    milestones,
  };
  return { ok: true, state: audit({ ...state, goals: [...state.goals, goal] }, ctx, "goal.created", "goal", goal.id, { kind: "personal", measurement: v.measurement }), goal };
}

export function updatePersonalGoal(state: AppState, goalId: string, raw: Omit<PersonalGoalInput, "milestones" | "measurement"> & Partial<Pick<PersonalGoalInput, "milestones" | "measurement">>, ctx: Ctx): Result<object> {
  const g = state.goals.find((x) => x.id === goalId && x.kind === "personal");
  if (!g) return fail("NOT_FOUND", "That goal no longer exists.");
  // The measurement type is fixed after creation so existing progress keeps its meaning.
  const parsed = personalGoalSchema.safeParse({ ...raw, measurement: g.measurement, milestones: raw.milestones ?? (g.milestones ?? []).map((m) => m.title) });
  if (!parsed.success) return fail("VALIDATION", "Please fix the highlighted fields.", zodFields(parsed.error));
  const v = parsed.data;
  const goal: Goal = {
    ...g,
    title: v.title,
    description: v.description,
    category: v.category,
    priority: v.priority,
    deadline: v.deadline,
    icon: v.icon,
    targetValue: g.measurement === "quantity" || g.measurement === "duration" ? v.targetValue : g.targetValue,
    unit: g.measurement === "quantity" ? v.unit : g.unit,
    updatedAt: iso(ctx),
  };
  let next: AppState = { ...state, goals: state.goals.map((x) => (x.id === goalId ? goal : x)) };
  next = audit(next, ctx, "goal.updated", "goal", goalId);
  return { ok: true, state: syncPersonalCompletion(next, goalId, ctx) };
}

/** Auto-complete when the explicit progress rule is satisfied; re-open if it no longer is. */
function syncPersonalCompletion(state: AppState, goalId: string, ctx: Ctx): AppState {
  const g = state.goals.find((x) => x.id === goalId);
  if (!g || g.kind !== "personal") return state;
  const p = personalProgress(g, state.progress);
  let updated = g;
  if (p.done && g.status === "active") updated = { ...g, status: "completed", completedAt: iso(ctx), events: [...g.events, ev(ctx, "completed")] };
  else if (!p.done && g.status === "completed") updated = { ...g, status: "active", completedAt: null, events: [...g.events, ev(ctx, "reopened")] };
  if (updated === g) return state;
  return audit({ ...state, goals: state.goals.map((x) => (x.id === goalId ? updated : x)) }, ctx, updated.status === "completed" ? "goal.completed" : "goal.reopened", "goal", goalId);
}

export function addMilestone(state: AppState, goalId: string, title: string, ctx: Ctx): Result<object> {
  const g = state.goals.find((x) => x.id === goalId && x.measurement === "milestone");
  if (!g) return fail("NOT_FOUND", "That goal no longer exists.");
  const t = title.trim();
  if (!t) return fail("VALIDATION", "Name the milestone.", { title: "Required" });
  const ms = g.milestones ?? [];
  const goal = { ...g, milestones: [...ms, { id: ctx.uid(), title: t.slice(0, 120), doneAt: null, position: ms.length }], updatedAt: iso(ctx) };
  const next = audit({ ...state, goals: state.goals.map((x) => (x.id === goalId ? goal : x)) }, ctx, "milestone.added", "goal", goalId, { title: t });
  return { ok: true, state: syncPersonalCompletion(next, goalId, ctx) };
}

export function toggleMilestone(state: AppState, goalId: string, milestoneId: string, ctx: Ctx): Result<object> {
  const g = state.goals.find((x) => x.id === goalId && x.measurement === "milestone");
  const m = g?.milestones?.find((x) => x.id === milestoneId);
  if (!g || !m) return fail("NOT_FOUND", "That milestone no longer exists.");
  const goal = { ...g, milestones: g.milestones!.map((x) => (x.id === milestoneId ? { ...x, doneAt: x.doneAt ? null : iso(ctx) } : x)), updatedAt: iso(ctx) };
  let next = audit({ ...state, goals: state.goals.map((x) => (x.id === goalId ? goal : x)) }, ctx, m.doneAt ? "milestone.reopened" : "milestone.done", "goal", goalId, { milestone: m.title });
  next = syncPersonalCompletion(next, goalId, ctx);
  return { ok: true, state: next };
}

/**
 * Explicit progress logging. Activities never add progress by themselves; the UI offers to log
 * progress when a linked activity is completed, and the user confirms the amount.
 */
export function logProgress(
  state: AppState,
  goalId: string,
  input: { delta: number; note?: string; occurrenceId?: string | null; date?: string; idempotencyKey?: string | null },
  ctx: Ctx,
): Result<{ entry: ProgressEntry; duplicate: boolean }> {
  const g = state.goals.find((x) => x.id === goalId && x.kind === "personal");
  if (!g) return fail("NOT_FOUND", "That goal no longer exists.");
  if (g.measurement !== "quantity" && g.measurement !== "duration" && g.measurement !== "completion") {
    return fail("INVALID_STATE", "Milestone goals progress by completing milestones.");
  }
  if (input.idempotencyKey) {
    const dup = state.progress.find((p) => p.idempotencyKey === input.idempotencyKey);
    if (dup) return { ok: true, state, entry: dup, duplicate: true };
  }
  if (!Number.isInteger(input.delta) || input.delta <= 0) return fail("VALIDATION", "Enter a whole number greater than zero.", { delta: "Must be at least 1" });
  if (g.status === "archived") return fail("INVALID_STATE", "Restore this goal before logging progress.");
  if (input.occurrenceId && state.progress.some((p) => p.occurrenceId === input.occurrenceId && p.goalId === goalId && !state.progress.some((r) => r.reversesId === p.id))) {
    return fail("CONFLICT", "Progress for this activity has already been logged.");
  }
  if (g.measurement === "completion" && state.progress.some((p) => p.goalId === goalId && p.delta > 0 && !state.progress.some((r) => r.reversesId === p.id))) {
    return fail("CONFLICT", "This goal is already marked done.");
  }
  const entry: ProgressEntry = {
    id: ctx.uid(),
    goalId,
    delta: g.measurement === "completion" ? 1 : input.delta,
    date: input.date ?? localDateOf(ctx.nowMs, state.profile.timezone),
    note: (input.note ?? "").trim().slice(0, 300),
    occurrenceId: input.occurrenceId ?? null,
    createdAt: iso(ctx),
    reversesId: null,
    idempotencyKey: input.idempotencyKey ?? null,
  };
  let next: AppState = { ...state, progress: [...state.progress, entry] };
  next = audit(next, ctx, "progress.logged", "progress_entry", entry.id, { goalId, delta: entry.delta });
  return { ok: true, state: syncPersonalCompletion(next, goalId, ctx), entry, duplicate: false };
}

/** Progress history is append-only: undo creates a reversing entry. */
export function reverseProgress(state: AppState, entryId: string, ctx: Ctx): Result<object> {
  const e = state.progress.find((x) => x.id === entryId);
  if (!e) return fail("NOT_FOUND", "That entry no longer exists.");
  if (e.reversesId) return fail("INVALID_STATE", "A reversal can't be reversed.");
  if (state.progress.some((x) => x.reversesId === entryId)) return fail("INVALID_STATE", "Already reversed.");
  const rev: ProgressEntry = {
    id: ctx.uid(),
    goalId: e.goalId,
    delta: -e.delta,
    date: localDateOf(ctx.nowMs, state.profile.timezone),
    note: `Reversal${e.note ? `: ${e.note}` : ""}`,
    occurrenceId: e.occurrenceId,
    createdAt: iso(ctx),
    reversesId: entryId,
    idempotencyKey: null,
  };
  let next = audit({ ...state, progress: [...state.progress, rev] }, ctx, "progress.reversed", "progress_entry", rev.id, { reverses: entryId });
  next = syncPersonalCompletion(next, e.goalId, ctx);
  return { ok: true, state: next };
}

export function setPersonalGoalStatus(state: AppState, goalId: string, status: Exclude<GoalStatus, "completed">, ctx: Ctx): Result<object> {
  const g = state.goals.find((x) => x.id === goalId && x.kind === "personal");
  if (!g) return fail("NOT_FOUND", "That goal no longer exists.");
  const type: GoalEvent["type"] = status === "paused" ? "paused" : status === "archived" ? "archived" : "resumed";
  const goal: Goal = { ...g, status, updatedAt: iso(ctx), events: [...g.events, ev(ctx, type)] };
  let next = audit({ ...state, goals: state.goals.map((x) => (x.id === goalId ? goal : x)) }, ctx, `goal.${status}`, "goal", goalId);
  if (status === "active") next = syncPersonalCompletion(next, goalId, ctx);
  return { ok: true, state: next };
}

/** Mark a goal complete by hand (quantity/duration/milestone goals the user decides are done). */
export function completePersonalGoal(state: AppState, goalId: string, ctx: Ctx): Result<object> {
  const g = state.goals.find((x) => x.id === goalId && x.kind === "personal");
  if (!g) return fail("NOT_FOUND", "That goal no longer exists.");
  if (g.status === "completed") return { ok: true, state };
  const goal: Goal = { ...g, status: "completed", completedAt: iso(ctx), updatedAt: iso(ctx), events: [...g.events, ev(ctx, "completed", { note: "Marked complete manually" })] };
  return { ok: true, state: audit({ ...state, goals: state.goals.map((x) => (x.id === goalId ? goal : x)) }, ctx, "goal.completed", "goal", goalId, { manual: true }) };
}
