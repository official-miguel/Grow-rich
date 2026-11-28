"use client";

import { Pin, Target, Wallet } from "lucide-react";
import { useUI } from "@/components/layout/ui-context";
import { Badge } from "@/components/ui/misc";
import { financialProgress, goalPace, txsForGoal } from "@/features/financial-goals/calc";
import { personalProgress } from "@/features/personal-goals/progress";
import type { AppView } from "@/hooks/use-app";
import { diffDays } from "@/lib/dates";
import type { Goal } from "@/types";
import { PaceNote, PriorityBadge } from "./goal-bits";
import { FINANCIAL_GRADIENT, GoalCard, PERSONAL_GRADIENT } from "./goal-card";

/** A money goal as a card: green, with a wallet. */
export function MoneyGoalCard({ app, g, onWidget }: { app: AppView; g: Goal; onWidget: boolean }) {
  const ui = useUI();
  const txs = txsForGoal(app.state.transactions, g.id);
  const p = financialProgress(g.targetMinor!, txs);
  const pace = goalPace(g, txs, app.today);
  const tag = g.status === "paused" ? "Paused" : g.status === "completed" ? "Reached" : { reached: "Reached", no_deadline: "Saving", on_track: "On track", behind: "Behind", overdue: "Past date" }[pace.status];
  const left = g.deadline ? diffDays(app.today, g.deadline) : null;
  return (
    <GoalCard
      fluid
      kindIcon={<Wallet className="h-4 w-4" aria-label="Money goal" />}
      tag={tag}
      eyebrow={`Money · ${g.category}`}
      title={g.title}
      line={`${app.fmtMoney(p.netMinor, g.currency!)} of ${app.fmtMoney(g.targetMinor!, g.currency!)}`}
      percent={p.percent}
      gradient={FINANCIAL_GRADIENT}
      onClick={() => ui.openFinancialGoal(g.id)}
      badges={
        <>
          {g.pinned && (
            <Badge tone="accent" icon={<Pin className="h-3 w-3" />}>
              Pinned
            </Badge>
          )}
          {onWidget && !g.pinned && <Badge tone="accent">On widget</Badge>}
          {g.status === "paused" && <Badge tone="warning">Paused</Badge>}
          <PriorityBadge priority={g.priority} />
          {left !== null && !p.reached && <Badge tone={left < 0 ? "danger" : "neutral"}>{left < 0 ? `${-left}d overdue` : `${left}d left`}</Badge>}
        </>
      }
      footer={g.status === "active" ? <PaceNote pace={pace} fmt={(m) => app.fmtMoney(m, g.currency!)} fmtDate={(x) => app.fmtDate(x)} className="mt-3 flex flex-wrap items-center gap-2 text-label text-muted" /> : undefined}
    />
  );
}

/** A personal goal as a card: purple, with a target. */
export function PersonalGoalCard({ app, g }: { app: AppView; g: Goal }) {
  const ui = useUI();
  const p = personalProgress(g, app.state.progress);
  const tag = g.status === "paused" ? "Paused" : p.done ? "Done" : ({ milestone: "Milestones", quantity: "Quantity", duration: "Time", completion: "Done or not" } as const)[g.measurement ?? "completion"];
  return (
    <GoalCard
      fluid
      kindIcon={<Target className="h-4 w-4" aria-label="Personal goal" />}
      tag={tag}
      eyebrow={`Personal · ${g.category}`}
      title={g.title}
      line={p.label}
      percent={p.percent}
      gradient={PERSONAL_GRADIENT}
      onClick={() => ui.openPersonalGoal(g.id)}
      badges={
        <>
          {g.status === "paused" && <Badge tone="warning">Paused</Badge>}
          <PriorityBadge priority={g.priority} />
          {g.deadline && <Badge>Due {app.fmtDate(g.deadline, { year: false })}</Badge>}
        </>
      }
    />
  );
}
