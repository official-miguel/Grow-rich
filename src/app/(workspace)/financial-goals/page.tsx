"use client";

import { Pin, Plus, Wallet } from "lucide-react";
import { useState } from "react";
import { GoalCard, FINANCIAL_GRADIENT } from "@/components/goals/goal-card";
import { PaceNote, PriorityBadge } from "@/components/goals/goal-bits";
import { useUI } from "@/components/layout/ui-context";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/form";
import { Badge, Card, EmptyState, ProgressBar } from "@/components/ui/misc";
import { useApp, type AppView } from "@/hooks/use-app";
import { financialProgress, goalPace, PRIORITY_RANK, selectWidgetGoal, txsForGoal } from "@/features/financial-goals/calc";
import { diffDays } from "@/lib/dates";

type Filter = "active" | "completed" | "archived";

export default function FinancialGoalsPage() {
  const app = useApp();
  if (!app) return null;
  return <Page app={app} />;
}

function Page({ app }: { app: AppView }) {
  const ui = useUI();
  const [filter, setFilter] = useState<Filter>("active");
  const all = app.state.goals.filter((g) => g.kind === "financial");
  const shown = all
    .filter((g) => (filter === "active" ? g.status === "active" || g.status === "paused" : g.status === filter))
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999"));
  const top = selectWidgetGoal(all);

  // Totals per currency: amounts in different currencies are never added together (no conversion).
  const totals = new Map<string, { saved: number; target: number }>();
  for (const g of all.filter((x) => x.status === "active")) {
    const p = financialProgress(g.targetMinor!, txsForGoal(app.state.transactions, g.id));
    const t = totals.get(g.currency!) ?? { saved: 0, target: 0 };
    totals.set(g.currency!, { saved: t.saved + p.netMinor, target: t.target + g.targetMinor! });
  }

  return (
    <>
      <PageHeader
        eyebrow="Money"
        title="Financial Goals"
        subtitle="Manual tracking, mathematically exact. Not a bank connection."
        actions={
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => ui.openFinancialForm()}>
            New goal
          </Button>
        }
      />
      {totals.size > 0 && (
        <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from(totals).map(([cur, t]) => (
            <div key={cur} className="ink-card rounded-3xl p-5 shadow-float">
              <span className="ink-fx" aria-hidden />
              <p className="eyebrow relative z-10 text-accent">Saved · {cur}</p>
              <p className="relative z-10 mt-2 whitespace-nowrap text-[30px] font-bold leading-9 tracking-tight tabular">{app.fmtMoney(t.saved, cur)}</p>
              <p className="relative z-10 text-label text-white/65 tabular">of {app.fmtMoney(t.target, cur)} across active goals</p>
              <div className="relative z-10 mt-3">
                <ProgressBar value={t.target ? Math.min(100, Math.floor((t.saved / t.target) * 100)) : 0} label={`Saved in ${cur}`} height={6} />
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="mb-4">
        <Segmented
          label="Filter goals"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "active", label: `Active (${all.filter((g) => g.status === "active" || g.status === "paused").length})` },
            { value: "completed", label: `Completed (${all.filter((g) => g.status === "completed").length})` },
            { value: "archived", label: `Archived (${all.filter((g) => g.status === "archived").length})` },
          ]}
        />
      </div>
      {shown.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            icon={<Wallet className="h-6 w-6" />}
            title={all.length === 0 ? "Give your next big purchase a destination." : `No ${filter} goals`}
            description={all.length === 0 ? "Set a target, record what you save, and see exactly what's left." : undefined}
            action={all.length === 0 ? <Button onClick={() => ui.openFinancialForm()}>Create your first goal</Button> : undefined}
          />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((g) => {
            const p = financialProgress(g.targetMinor!, txsForGoal(app.state.transactions, g.id));
            const pace = goalPace(g, txsForGoal(app.state.transactions, g.id), app.today);
            const tag = g.status === "paused" ? "Paused" : { reached: "Reached", no_deadline: "Saving", on_track: "On track", behind: "Behind", overdue: "Past date" }[pace.status];
            const left = g.deadline ? diffDays(app.today, g.deadline) : null;
            return (
              <GoalCard
                key={g.id}
                fluid
                tag={tag}
                eyebrow={g.category}
                title={g.title}
                line={`${app.fmtMoney(p.netMinor, g.currency!)} of ${app.fmtMoney(g.targetMinor!, g.currency!)}`}
                percent={p.percent}
                gradient={FINANCIAL_GRADIENT}
                onClick={() => ui.openFinancialGoal(g.id)}
                badges={
                  <>
                    {g.pinned && <Badge tone="accent" icon={<Pin className="h-3 w-3" />}>Pinned</Badge>}
                    {top?.id === g.id && !g.pinned && <Badge tone="accent">On widget</Badge>}
                    {g.status === "paused" && <Badge tone="warning">Paused</Badge>}
                    <PriorityBadge priority={g.priority} />
                    {left !== null && !p.reached && <Badge tone={left < 0 ? "danger" : "neutral"}>{left < 0 ? `${-left}d overdue` : `${left}d left`}</Badge>}
                  </>
                }
                footer={g.status === "active" ? <PaceNote pace={pace} fmt={(m) => app.fmtMoney(m, g.currency!)} fmtDate={(x) => app.fmtDate(x)} className="mt-3 flex flex-wrap items-center gap-2 text-label text-muted" /> : undefined}
              />
            );
          })}
        </div>
      )}
    </>
  );
}
