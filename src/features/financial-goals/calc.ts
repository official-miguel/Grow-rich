import { addMoney, percentOf } from "@/lib/currency";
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
