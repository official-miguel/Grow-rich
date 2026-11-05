"use client";

import { useMemo } from "react";
import { financialProgress, selectWidgetGoal, txsForGoal } from "@/features/financial-goals/calc";
import { nextActivity, occurrencesOn } from "@/lib/services/activity-service";
import { chainStats, evaluateDate } from "@/lib/services/consistency-service";
import { personalProgress } from "@/features/personal-goals/progress";
import { addDays } from "@/lib/dates";
import type { AppView } from "./use-app";

/** Everything the overview and widget show, derived from records (no stored counters). */
export function useDashboard(app: AppView) {
  const { state, nowMs, today } = app;
  return useMemo(() => {
    const todays = occurrencesOn(state, today).filter((o) => o.state !== "cancelled" && o.state !== "rescheduled");
    const doneIds = new Set(state.completions.map((c) => c.occurrenceId));
    const done = todays.filter((o) => doneIds.has(o.id)).length;
    const next = nextActivity(state, nowMs);
    const goal = selectWidgetGoal(state.goals);
    const goalProgress = goal ? financialProgress(goal.targetMinor ?? 0, txsForGoal(state.transactions, goal.id)) : null;
    const stats = chainStats(state, nowMs);
    const todayEval = evaluateDate(state, today, nowMs);
    const personal = state.goals
      .filter((g) => g.kind === "personal" && g.status === "active")
      .map((g) => ({ goal: g, progress: personalProgress(g, state.progress) }));
    const achievements = [
      ...state.goals.filter((g) => g.status === "completed" && g.completedAt).map((g) => ({ at: g.completedAt!, text: `Completed “${g.title}”`, kind: g.kind })),
      ...Object.values(state.daily)
        .filter((d) => d.status === "green" && d.date >= addDays(today, -14))
        .map((d) => ({ at: d.evaluatedAt, text: `Green day · ${d.completed} required done`, kind: "chain" as const })),
    ]
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 4);
    return {
      todays,
      done,
      total: todays.length,
      percent: todays.length ? Math.round((done / todays.length) * 100) : 0,
      next,
      goal,
      goalProgress,
      stats,
      todayEval,
      personal,
      achievements,
      isEmpty: state.series.length === 0 && state.goals.length === 0,
    };
  }, [state, nowMs, today]);
}

export type Dashboard = ReturnType<typeof useDashboard>;
