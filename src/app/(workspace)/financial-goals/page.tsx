"use client";

import { Pin, Plus, Wallet } from "lucide-react";
import { useState } from "react";
import { PriorityBadge } from "@/components/goals/goal-bits";
import { useUI } from "@/components/layout/ui-context";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/form";
import { Badge, Card, EmptyState, ProgressBar } from "@/components/ui/misc";
import { useApp, type AppView } from "@/hooks/use-app";
import { financialProgress, PRIORITY_RANK, selectWidgetGoal, txsForGoal } from "@/features/financial-goals/calc";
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
            <Card key={cur} className="p-5">
              <p className="text-label text-muted">Saved across active goals · {cur}</p>
              <p className="text-figure tabular">{app.fmtMoney(t.saved, cur)}</p>
              <p className="text-label text-muted tabular">of {app.fmtMoney(t.target, cur)} targeted</p>
            </Card>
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
        <div className="grid gap-4 md:grid-cols-2">
          {shown.map((g) => {
            const p = financialProgress(g.targetMinor!, txsForGoal(app.state.transactions, g.id));
            const left = g.deadline ? diffDays(app.today, g.deadline) : null;
            return (
              <Card key={g.id} interactive className="p-5" onClick={() => ui.openFinancialGoal(g.id)}>
                <div className="mb-3 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-card">{g.title}</p>
                    <p className="text-label text-muted">{g.category}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end gap-1">
                    {g.pinned && <Badge tone="accent" icon={<Pin className="h-3 w-3" />}>Pinned</Badge>}
                    {top?.id === g.id && !g.pinned && <Badge tone="accent">On widget</Badge>}
                    {g.status === "paused" && <Badge tone="warning">Paused</Badge>}
                    <PriorityBadge priority={g.priority} />
                  </div>
                </div>
                <div className="flex items-end justify-between">
                  <p className="text-figure tabular">{app.fmtMoney(p.netMinor, g.currency!)}</p>
                  <p className="pb-1 text-body text-muted tabular">/ {app.fmtMoney(g.targetMinor!, g.currency!)}</p>
                </div>
                <div className="my-3">
                  <ProgressBar value={p.percent} tone={p.reached ? "success" : "accent"} label={`${g.title} progress`} />
                </div>
                <div className="flex items-center justify-between text-label text-muted">
                  <span className="tabular">{p.percent}%{p.overfundedMinor > 0 && ` · +${app.fmtMoney(p.overfundedMinor, g.currency!)} over`}</span>
                  <span className="tabular">{p.reached ? "Target reached" : `${app.fmtMoney(p.remainingMinor, g.currency!)} to go`}{left !== null && !p.reached ? ` · ${left < 0 ? `${-left}d overdue` : `${left}d left`}` : ""}</span>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
