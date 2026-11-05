import { describe, expect, it } from "vitest";
import { financialProgress, selectWidgetGoal } from "@/features/financial-goals/calc";
import { createFinancialGoal, recordTransaction, reverseTransaction, setPinned, setGoalStatus } from "@/lib/services/financial-service";
import { ctxAt, ok, stateIn } from "./helpers";
import type { FinancialTransaction, Goal } from "@/types";

const ctx = () => ctxAt("2025-03-10", "10:00");
const goalInput = (over = {}) => ({
  title: "Laptop",
  description: "",
  targetMinor: 100000,
  currency: "KES",
  deadline: null,
  priority: "medium" as const,
  category: "General",
  icon: "target",
  ...over,
});

function tx(type: FinancialTransaction["type"], amountMinor: number): FinancialTransaction {
  return { id: Math.random().toString(), goalId: "g", type, amountMinor, date: "2025-03-01", description: "", createdAt: "", reversesId: null, idempotencyKey: null };
}

describe("financial calculations", () => {
  it("net = contributions - withdrawals + adjustments", () => {
    const p = financialProgress(100000, [tx("contribution", 50000), tx("contribution", 20000), tx("withdrawal", 10000), tx("adjustment", 500), tx("adjustment", -200)]);
    expect(p.netMinor).toBe(60300);
    expect(p.remainingMinor).toBe(39700);
    expect(p.percent).toBe(60.3);
  });
  it("overfunded goals cap the percent but keep the real amount", () => {
    const p = financialProgress(100000, [tx("contribution", 150000)]);
    expect(p.percent).toBe(100);
    expect(p.actualPercent).toBe(150);
    expect(p.netMinor).toBe(150000);
    expect(p.remainingMinor).toBe(0);
    expect(p.overfundedMinor).toBe(50000);
    expect(p.reached).toBe(true);
  });
  it("is exact for cent-level amounts (0.1 + 0.2)", () => {
    expect(financialProgress(1000, [tx("contribution", 10), tx("contribution", 20)]).netMinor).toBe(30);
  });
  it("rejects a zero or negative target", () => {
    expect(createFinancialGoal(stateIn(), goalInput({ targetMinor: 0 }), ctx()).ok).toBe(false);
    expect(createFinancialGoal(stateIn(), goalInput({ targetMinor: -5 }), ctx()).ok).toBe(false);
  });
  it("rejects unsupported currency", () => {
    expect(createFinancialGoal(stateIn(), goalInput({ currency: "XXX" }), ctx()).ok).toBe(false);
  });
});

describe("ledger", () => {
  it("records transactions, auto-completes at target and keeps history", () => {
    const s = ok(createFinancialGoal(stateIn(), goalInput(), ctx()));
    const goalId = s.goal.id;
    const a = ok(recordTransaction(s.state, { goalId, type: "contribution", amountMinor: 60000, date: "2025-03-09", description: "", idempotencyKey: null }, ctx()));
    expect(a.goalCompleted).toBe(false);
    const b = ok(recordTransaction(a.state, { goalId, type: "contribution", amountMinor: 45000, date: "2025-03-10", description: "", idempotencyKey: null }, ctx()));
    expect(b.goalCompleted).toBe(true);
    const goal = b.state.goals[0];
    expect(goal.status).toBe("completed");
    expect(goal.completedAt).not.toBeNull();
    expect(goal.events.map((e) => e.type)).toEqual(["created", "completed"]);
    expect(b.state.transactions).toHaveLength(2);
  });
  it("is idempotent for repeated requests", () => {
    const s = ok(createFinancialGoal(stateIn(), goalInput(), ctx()));
    const input = { goalId: s.goal.id, type: "contribution" as const, amountMinor: 1000, date: "2025-03-10", description: "", idempotencyKey: "key-12345678" };
    const a = ok(recordTransaction(s.state, input, ctx()));
    const b = ok(recordTransaction(a.state, input, ctx()));
    expect(b.duplicate).toBe(true);
    expect(b.state.transactions).toHaveLength(1);
  });
  it("blocks over-withdrawal, zero amounts and future dates", () => {
    const s = ok(createFinancialGoal(stateIn(), goalInput(), ctx()));
    const goalId = s.goal.id;
    expect(recordTransaction(s.state, { goalId, type: "withdrawal", amountMinor: 100, date: "2025-03-10", description: "", idempotencyKey: null }, ctx()).ok).toBe(false);
    expect(recordTransaction(s.state, { goalId, type: "contribution", amountMinor: 0, date: "2025-03-10", description: "", idempotencyKey: null }, ctx()).ok).toBe(false);
    expect(recordTransaction(s.state, { goalId, type: "contribution", amountMinor: 100, date: "2025-03-11", description: "", idempotencyKey: null }, ctx()).ok).toBe(false);
  });
  it("corrects by reversal, never by editing; reopens a goal that falls below target", () => {
    const s = ok(createFinancialGoal(stateIn(), goalInput(), ctx()));
    const goalId = s.goal.id;
    const a = ok(recordTransaction(s.state, { goalId, type: "contribution", amountMinor: 100000, date: "2025-03-10", description: "oops", idempotencyKey: null }, ctx()));
    expect(a.state.goals[0].status).toBe("completed");
    const r = ok(reverseTransaction(a.state, a.transaction.id, ctx()));
    expect(r.state.transactions).toHaveLength(2);
    expect(r.state.transactions[0]).toEqual(a.state.transactions[0]);
    expect(financialProgress(100000, r.state.transactions).netMinor).toBe(0);
    expect(r.state.goals[0].status).toBe("active");
    expect(r.state.goals[0].events.map((e) => e.type)).toEqual(["created", "completed", "reopened"]);
    expect(reverseTransaction(r.state, a.transaction.id, ctx()).ok).toBe(false);
    expect(reverseTransaction(r.state, r.transaction.id, ctx()).ok).toBe(false);
  });
});

describe("widget goal priority", () => {
  const g = (id: string, over: Partial<Goal>): Goal => ({
    id, kind: "financial", title: id, description: "", category: "", priority: "medium", deadline: null, status: "active", icon: "",
    createdAt: "2025-01-01T00:00:00Z", updatedAt: "", completedAt: null, lastSelectedAt: null, events: [], currency: "KES", targetMinor: 1000, pinned: false, ...over,
  });
  it("picks highest priority, then nearest deadline, then most recently selected", () => {
    expect(selectWidgetGoal([g("a", { priority: "low" }), g("b", { priority: "critical" }), g("c", { priority: "high" })])!.id).toBe("b");
    expect(selectWidgetGoal([g("a", { deadline: "2025-09-01" }), g("b", { deadline: "2025-05-01" }), g("c", { deadline: null })])!.id).toBe("b");
    expect(selectWidgetGoal([g("a", { lastSelectedAt: "2025-01-01T00:00:00Z" }), g("b", { lastSelectedAt: "2025-02-01T00:00:00Z" })])!.id).toBe("b");
  });
  it("ignores inactive goals and puts pinned first", () => {
    expect(selectWidgetGoal([g("a", { priority: "critical", status: "paused" }), g("b", { priority: "low" })])!.id).toBe("b");
    expect(selectWidgetGoal([g("a", { priority: "critical" }), g("b", { priority: "low", pinned: true })])!.id).toBe("b");
    expect(selectWidgetGoal([g("a", { status: "completed" }), g("b", { kind: "personal" })])).toBeNull();
    expect(selectWidgetGoal([])).toBeNull();
  });
  it("pinning is exclusive and only for active goals", () => {
    let s = ok(createFinancialGoal(stateIn(), goalInput({ title: "A" }), ctx())).state;
    s = ok(createFinancialGoal(s, goalInput({ title: "B" }), ctx())).state;
    s = ok(setPinned(s, s.goals[0].id, true, ctx())).state;
    s = ok(setPinned(s, s.goals[1].id, true, ctx())).state;
    expect(s.goals.map((x) => x.pinned)).toEqual([false, true]);
    s = ok(setGoalStatus(s, s.goals[1].id, "paused", ctx())).state;
    expect(s.goals[1].pinned).toBe(false);
    expect(setPinned(s, s.goals[1].id, true, ctx()).ok).toBe(false);
  });
});
