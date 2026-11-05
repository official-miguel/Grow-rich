import { financialProgress, txsForGoal, validateTransaction } from "@/features/financial-goals/calc";
import { localDateOf } from "@/lib/dates";
import { financialGoalSchema, transactionSchema, type FinancialGoalInput, type TransactionInput } from "@/lib/validation/schemas";
import type { AppState, FinancialTransaction, Goal, GoalEvent, GoalStatus } from "@/types";
import { audit, fail, iso, zodFields, type Ctx, type Result } from "./common";

const ev = (ctx: Ctx, type: GoalEvent["type"], extra: Partial<GoalEvent> = {}): GoalEvent => ({ id: ctx.uid(), at: iso(ctx), type, ...extra });

export function createFinancialGoal(state: AppState, raw: FinancialGoalInput, ctx: Ctx): Result<{ goal: Goal }> {
  const parsed = financialGoalSchema.safeParse(raw);
  if (!parsed.success) return fail("VALIDATION", "Please fix the highlighted fields.", zodFields(parsed.error));
  const v = parsed.data;
  const t = iso(ctx);
  const goal: Goal = {
    id: ctx.uid(),
    kind: "financial",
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
    currency: v.currency,
    targetMinor: v.targetMinor,
    pinned: false,
  };
  const next = audit({ ...state, goals: [...state.goals, goal] }, ctx, "goal.created", "goal", goal.id, { kind: "financial", targetMinor: v.targetMinor, currency: v.currency });
  return { ok: true, state: next, goal };
}

export function updateFinancialGoal(state: AppState, goalId: string, raw: FinancialGoalInput, ctx: Ctx): Result<{ goal: Goal }> {
  const parsed = financialGoalSchema.safeParse(raw);
  if (!parsed.success) return fail("VALIDATION", "Please fix the highlighted fields.", zodFields(parsed.error));
  const v = parsed.data;
  const g = state.goals.find((x) => x.id === goalId && x.kind === "financial");
  if (!g) return fail("NOT_FOUND", "That goal no longer exists.");
  const hasTx = state.transactions.some((t) => t.goalId === goalId);
  if (hasTx && v.currency !== g.currency) {
    return fail("CONFLICT", "The currency can't change once money has been recorded. Create a new goal instead (no conversion is performed).", { currency: "Locked after the first transaction" });
  }
  const goal: Goal = { ...g, ...v, updatedAt: iso(ctx) };
  let next: AppState = { ...state, goals: state.goals.map((x) => (x.id === goalId ? goal : x)) };
  next = audit(next, ctx, "goal.updated", "goal", goalId, { targetMinor: v.targetMinor });
  next = syncCompletion(next, goalId, ctx);
  return { ok: true, state: next, goal: next.goals.find((x) => x.id === goalId)! };
}

/** Auto-complete when the target is reached; re-open if net falls back below. History is kept in `events`. */
function syncCompletion(state: AppState, goalId: string, ctx: Ctx): AppState {
  const g = state.goals.find((x) => x.id === goalId);
  if (!g || g.kind !== "financial") return state;
  const p = financialProgress(g.targetMinor ?? 0, txsForGoal(state.transactions, goalId));
  let updated = g;
  if (p.reached && g.status === "active") {
    updated = { ...g, status: "completed", completedAt: iso(ctx), events: [...g.events, ev(ctx, "completed", { netMinor: p.netMinor })] };
  } else if (!p.reached && g.status === "completed") {
    updated = { ...g, status: "active", completedAt: null, events: [...g.events, ev(ctx, "reopened", { netMinor: p.netMinor })] };
  }
  if (updated === g) return state;
  return audit({ ...state, goals: state.goals.map((x) => (x.id === goalId ? updated : x)) }, ctx, updated.status === "completed" ? "goal.completed" : "goal.reopened", "goal", goalId, { netMinor: p.netMinor });
}

export function recordTransaction(state: AppState, raw: TransactionInput, ctx: Ctx): Result<{ transaction: FinancialTransaction; duplicate: boolean; goalCompleted: boolean }> {
  const parsed = transactionSchema.safeParse(raw);
  if (!parsed.success) return fail("VALIDATION", "Please fix the highlighted fields.", zodFields(parsed.error));
  const v = parsed.data;

  if (v.idempotencyKey) {
    const dup = state.transactions.find((t) => t.idempotencyKey === v.idempotencyKey);
    if (dup) return { ok: true, state, transaction: dup, duplicate: true, goalCompleted: false };
  }
  const goal = state.goals.find((g) => g.id === v.goalId && g.kind === "financial");
  if (!goal) return fail("NOT_FOUND", "That goal no longer exists.");
  if (goal.status === "archived") return fail("INVALID_STATE", "Archived goals can't receive transactions. Restore it first.");
  if (v.date > localDateOf(ctx.nowMs, state.profile.timezone)) return fail("VALIDATION", "Transactions can't be dated in the future.", { date: "Date is in the future" });

  const progress = financialProgress(goal.targetMinor ?? 0, txsForGoal(state.transactions, goal.id));
  const err = validateTransaction(v.type, v.amountMinor, progress.netMinor);
  if (err) return fail("VALIDATION", err, { amount: err });

  const tx: FinancialTransaction = {
    id: ctx.uid(),
    goalId: v.goalId,
    type: v.type,
    amountMinor: v.amountMinor,
    date: v.date,
    description: v.description,
    createdAt: iso(ctx),
    reversesId: null,
    idempotencyKey: v.idempotencyKey,
  };
  let next: AppState = { ...state, transactions: [...state.transactions, tx] };
  next = audit(next, ctx, "transaction.recorded", "financial_transaction", tx.id, { goalId: tx.goalId, type: tx.type, amountMinor: tx.amountMinor });
  const wasCompleted = goal.status === "completed";
  next = syncCompletion(next, goal.id, ctx);
  const goalCompleted = !wasCompleted && next.goals.find((g) => g.id === goal.id)?.status === "completed";
  return { ok: true, state: next, transaction: tx, duplicate: false, goalCompleted };
}

/**
 * Confirmed transactions are never edited or deleted. A mistake is corrected by a REVERSING
 * adjustment that points at the original, so the ledger stays a faithful history.
 */
export function reverseTransaction(state: AppState, txId: string, ctx: Ctx, key: string | null = null): Result<{ transaction: FinancialTransaction }> {
  const orig = state.transactions.find((t) => t.id === txId);
  if (!orig) return fail("NOT_FOUND", "That transaction no longer exists.");
  if (orig.reversesId) return fail("INVALID_STATE", "A reversal can't be reversed. Record a new transaction instead.");
  if (state.transactions.some((t) => t.reversesId === txId)) return fail("INVALID_STATE", "This transaction has already been reversed.");
  const signed = orig.type === "contribution" ? orig.amountMinor : orig.type === "withdrawal" ? -orig.amountMinor : orig.amountMinor;
  const tx: FinancialTransaction = {
    id: ctx.uid(),
    goalId: orig.goalId,
    type: "adjustment",
    amountMinor: -signed,
    date: localDateOf(ctx.nowMs, state.profile.timezone),
    description: `Reversal of ${orig.type}${orig.description ? `: ${orig.description}` : ""}`,
    createdAt: iso(ctx),
    reversesId: txId,
    idempotencyKey: key,
  };
  let next: AppState = { ...state, transactions: [...state.transactions, tx] };
  next = audit(next, ctx, "transaction.reversed", "financial_transaction", tx.id, { reverses: txId });
  next = syncCompletion(next, orig.goalId, ctx);
  return { ok: true, state: next, transaction: tx };
}

export function setPinned(state: AppState, goalId: string, pinned: boolean, ctx: Ctx): Result<object> {
  const g = state.goals.find((x) => x.id === goalId && x.kind === "financial");
  if (!g) return fail("NOT_FOUND", "That goal no longer exists.");
  if (pinned && g.status !== "active") return fail("INVALID_STATE", "Only active goals can be pinned.");
  const goals = state.goals.map((x) => {
    if (x.kind !== "financial") return x;
    if (x.id === goalId) return { ...x, pinned, updatedAt: iso(ctx), events: [...x.events, ev(ctx, pinned ? "pinned" : "unpinned")] };
    return pinned && x.pinned ? { ...x, pinned: false } : x;
  });
  return { ok: true, state: audit({ ...state, goals }, ctx, pinned ? "goal.pinned" : "goal.unpinned", "goal", goalId) };
}

export function touchGoal(state: AppState, goalId: string, ctx: Ctx): AppState {
  return { ...state, goals: state.goals.map((g) => (g.id === goalId ? { ...g, lastSelectedAt: iso(ctx) } : g)) };
}

/** Pause / resume / archive / restore. Completion is driven by progress, not set by hand. */
export function setGoalStatus(state: AppState, goalId: string, status: Exclude<GoalStatus, "completed">, ctx: Ctx): Result<object> {
  const g = state.goals.find((x) => x.id === goalId);
  if (!g) return fail("NOT_FOUND", "That goal no longer exists.");
  if (g.status === "completed" && status === "active") return fail("INVALID_STATE", "This goal is already complete.");
  const type: GoalEvent["type"] = status === "paused" ? "paused" : status === "archived" ? "archived" : "resumed";
  const goal: Goal = { ...g, status, pinned: status === "active" ? g.pinned : false, updatedAt: iso(ctx), events: [...g.events, ev(ctx, type)] };
  return { ok: true, state: audit({ ...state, goals: state.goals.map((x) => (x.id === goalId ? goal : x)) }, ctx, `goal.${status}`, "goal", goalId) };
}
