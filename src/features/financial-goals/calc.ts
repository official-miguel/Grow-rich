import { addMoney, percentOf } from "@/lib/currency";
import { addDays, diffDays, type LocalDate } from "@/lib/dates";
import type { FinancialTransaction, Goal, Priority } from "@/types";

export const PRIORITY_RANK: Record<Priority, number> = { critical: 0, high: 1, medium: 2, low: 3 };
export const PRIORITIES: Priority[] = ["critical", "high", "medium", "low"];

export interface FinancialProgress {
  contributionsMinor: number;
  withdrawalsMinor: number;
  adjustmentsMinor: number;
  /** contributions − withdrawals + adjustments (signed). May exceed target. */
  netMinor: number;
  remainingMinor: number;
  /** Capped to 100 for display. */
  percent: number;
  /** Uncapped, for "overfunded" messaging. */
  actualPercent: number;
  reached: boolean;
  overfundedMinor: number;
}

/** Net progress = contributions − withdrawals + adjustments. Integers only. */
export function financialProgress(targetMinor: number, txs: FinancialTransaction[]): FinancialProgress {
  let c = 0;
  let w = 0;
  let a = 0;
  for (const t of txs) {
    if (t.type === "contribution") c = addMoney(c, t.amountMinor);
    else if (t.type === "withdrawal") w = addMoney(w, t.amountMinor);
    else a = addMoney(a, t.amountMinor);
  }
  const net = addMoney(addMoney(c, -w), a);
  const remaining = Math.max(0, targetMinor - net);
  const actual = targetMinor > 0 ? percentOf(Math.max(0, net), targetMinor, 1) : 0;
  return {
    contributionsMinor: c,
    withdrawalsMinor: w,
    adjustmentsMinor: a,
    netMinor: net,
    remainingMinor: remaining,
    percent: Math.min(100, actual),
    actualPercent: actual,
    reached: targetMinor > 0 && net >= targetMinor,
    overfundedMinor: Math.max(0, net - targetMinor),
  };
}

export function txsForGoal(all: FinancialTransaction[], goalId: string): FinancialTransaction[] {
  return all.filter((t) => t.goalId === goalId);
}

/**
 * Widget goal selection.
 * Active goals only → pinned first → priority → nearest deadline (none last) → most recently selected.
 */
export function selectWidgetGoal(goals: Goal[]): Goal | null {
  const active = goals.filter((g) => g.kind === "financial" && g.status === "active");
  if (active.length === 0) return null;
  const sorted = [...active].sort((a, b) => {
    const pin = Number(!!b.pinned) - Number(!!a.pinned);
    if (pin) return pin;
    const pr = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (pr) return pr;
    const da = a.deadline ?? "9999-99-99";
    const db = b.deadline ?? "9999-99-99";
    if (da !== db) return da < db ? -1 : 1;
    const sa = a.lastSelectedAt ?? "";
    const sb = b.lastSelectedAt ?? "";
    if (sa !== sb) return sa > sb ? -1 : 1;
    return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
  });
  return sorted[0];
}

/** Validate a prospective transaction against the ledger. Returns an error message or null. */
export function validateTransaction(
  type: FinancialTransaction["type"],
  amountMinor: number,
  currentNetMinor: number,
): string | null {
  if (!Number.isSafeInteger(amountMinor)) return "Amount is not valid.";
  if (type !== "adjustment" && amountMinor <= 0) return "Amount must be greater than zero.";
  if (type === "adjustment" && amountMinor === 0) return "An adjustment can't be zero.";
  if (type === "withdrawal" && amountMinor > currentNetMinor) return "You can't withdraw more than the amount saved so far.";
  return null;
}

// ---------------------------------------------------------------- pace

export type PaceStatus = "reached" | "no_deadline" | "on_track" | "behind" | "overdue";

export interface GoalPace {
  status: PaceStatus;
  /** Whole days from today to the deadline (negative = overdue), null without a deadline. */
  daysLeft: number | null;
  /** What it takes per week from today to land exactly on the deadline (rounded up), null without a usable deadline. */
  neededPerWeekMinor: number | null;
  /** Average net saved per week over the last 28 days. */
  recentPerWeekMinor: number;
  /** When the recent pace reaches the target, null when nothing was saved recently. */
  projectedDate: LocalDate | null;
  /** The contribution amount worth offering in one tap: the weekly need, else the usual amount. Null when there is nothing sensible. */
  suggestedMinor: number | null;
  /** The most recent contribution, for "same as last time". */
  lastContributionMinor: number | null;
}

const RECENT_DAYS = 28;

/**
 * Where a goal stands against its deadline, from the ledger only. Pure: nothing is stored.
 * "On track" means the last 28 days' pace would reach the target by the deadline.
 */
export function goalPace(goal: Pick<Goal, "deadline" | "targetMinor">, txs: FinancialTransaction[], today: LocalDate): GoalPace {
  const target = goal.targetMinor ?? 0;
  const progress = financialProgress(target, txs);
  const from = addDays(today, -(RECENT_DAYS - 1));
  let recentNet = 0;
  for (const t of txs) {
    if (t.date < from || t.date > today) continue;
    if (t.type === "contribution") recentNet = addMoney(recentNet, t.amountMinor);
    else if (t.type === "withdrawal") recentNet = addMoney(recentNet, -t.amountMinor);
    else recentNet = addMoney(recentNet, t.amountMinor);
  }
  const recentPerWeek = Math.max(0, Math.round((recentNet * 7) / RECENT_DAYS));
  const reversed = new Set(txs.filter((t) => t.reversesId).map((t) => t.reversesId));
  const lastContribution = [...txs]
    .filter((t) => t.type === "contribution" && !reversed.has(t.id))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))[0];
  const last = lastContribution?.amountMinor ?? null;

  const dailyRate = recentNet > 0 ? recentNet / RECENT_DAYS : 0;
  const projectedDate = progress.remainingMinor > 0 && dailyRate > 0 ? addDays(today, Math.ceil(progress.remainingMinor / dailyRate)) : null;
  const daysLeft = goal.deadline ? diffDays(today, goal.deadline) : null;

  let needed: number | null = null;
  if (progress.remainingMinor > 0 && daysLeft !== null && daysLeft > 0) needed = Math.ceil((progress.remainingMinor * 7) / Math.max(7, daysLeft)); // never asks for more than the whole remainder in the final week
  if (needed !== null) needed = Math.min(needed, progress.remainingMinor);

  let status: PaceStatus;
  if (progress.reached) status = "reached";
  else if (daysLeft === null) status = "no_deadline";
  else if (daysLeft < 0) status = "overdue";
  else status = projectedDate && projectedDate <= (goal.deadline as LocalDate) ? "on_track" : "behind";

  const suggested = progress.reached ? null : needed ?? (last !== null ? Math.min(last, progress.remainingMinor) : null);
  return { status, daysLeft, neededPerWeekMinor: needed, recentPerWeekMinor: recentPerWeek, projectedDate, suggestedMinor: suggested && suggested > 0 ? suggested : null, lastContributionMinor: last };
}
