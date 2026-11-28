"use client";

import { ArrowDownRight, ArrowUpRight, Archive, Pause, Pencil, Pin, PinOff, Play, Plus, RotateCcw, SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { Badge, EmptyState, ProgressBar } from "@/components/ui/misc";
import { ConfirmDialog, Overlay } from "@/components/ui/overlay";
import { useUI } from "@/components/layout/ui-context";
import { useActions } from "@/hooks/use-actions";
import type { AppView } from "@/hooks/use-app";
import { financialProgress, goalPace, txsForGoal } from "@/features/financial-goals/calc";
import { diffDays } from "@/lib/dates";
import { cn } from "@/lib/cn";
import type { FinancialTransaction } from "@/types";
import { PaceNote, PriorityBadge } from "./goal-bits";

const txMeta = {
  contribution: { label: "Contribution", icon: ArrowUpRight, tone: "text-success" },
  withdrawal: { label: "Withdrawal", icon: ArrowDownRight, tone: "text-danger" },
  adjustment: { label: "Adjustment", icon: SlidersHorizontal, tone: "text-muted" },
} as const;

export function FinancialGoalDetail({ app }: { app: AppView }) {
  const { ui, close, openTx, openFinancialForm } = useUI();
  const id = ui.financialGoalId;
  const goal = id ? app.state.goals.find((g) => g.id === id) : undefined;
  const actions = useActions();
  const [reverse, setReverse] = useState<FinancialTransaction | null>(null);

  useEffect(() => {
    if (id) actions.touchGoal(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!goal) return <Overlay open={false} onClose={() => {}} title="">{null}</Overlay>;
  const cur = goal.currency!;
  const txs = txsForGoal(app.state.transactions, goal.id);
  const p = financialProgress(goal.targetMinor!, txs);
  const sorted = [...txs].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const reversedIds = new Set(txs.filter((t) => t.reversesId).map((t) => t.reversesId));
  const pace = goalPace(goal, txs, app.today);
  const left = goal.deadline ? diffDays(app.today, goal.deadline) : null;
  const active = goal.status === "active";

  return (
    <>
      <Overlay
        open={!!id}
        onClose={() => close("financialGoalId")}
        variant="drawer"
        title={goal.title}
        description={goal.description || goal.category}
        headerExtra={
          <IconButton label="Edit goal" onClick={() => (close("financialGoalId"), openFinancialForm(goal.id))}>
            <Pencil className="h-4 w-4" />
          </IconButton>
        }
        footer={
          <>
            {goal.status !== "archived" ? (
              <>
                {goal.status === "paused" ? (
                  <Button variant="ghost" icon={<Play className="h-4 w-4" />} onClick={() => actions.setFinancialStatus(goal.id, "active")}>
                    Resume
                  </Button>
                ) : (
                  active && (
                    <Button variant="ghost" icon={<Pause className="h-4 w-4" />} onClick={() => actions.setFinancialStatus(goal.id, "paused")}>
                      Pause
                    </Button>
                  )
                )}
                <Button variant="ghost" icon={<Archive className="h-4 w-4" />} onClick={() => actions.setFinancialStatus(goal.id, "archived")}>
                  Archive
                </Button>
                <Button icon={<Plus className="h-4 w-4" />} onClick={() => openTx(goal.id, "contribution")}>
                  Add money
                </Button>
              </>
            ) : (
              <Button variant="secondary" onClick={() => actions.setFinancialStatus(goal.id, "active")}>
                Restore goal
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-6">
          <div>
            <div className="flex items-end justify-between gap-2">
              <div>
                <p className="text-label text-muted">Saved</p>
                <p className="whitespace-nowrap text-[28px] font-bold leading-9 tracking-tight tabular sm:text-figure">{app.fmtMoney(p.netMinor, cur)}</p>
              </div>
              <div className="text-right">
                <p className="text-label text-muted">Target</p>
                <p className="whitespace-nowrap text-body font-semibold tabular sm:text-card">{app.fmtMoney(goal.targetMinor!, cur)}</p>
              </div>
            </div>
            <div className="mt-3">
              <ProgressBar value={p.percent} tone={p.reached ? "success" : "accent"} label={`${goal.title} progress`} height={10} />
            </div>
            <div className="mt-2 flex items-center justify-between text-body">
              <span className="tabular font-medium">{p.percent}%</span>
              <span className="tabular text-muted">{p.reached ? (p.overfundedMinor > 0 ? `Exceeded by ${app.fmtMoney(p.overfundedMinor, cur)}` : "Target reached") : `${app.fmtMoney(p.remainingMinor, cur)} to go`}</span>
            </div>
          </div>

          {active && <PaceNote pace={pace} fmt={(m) => app.fmtMoney(m, cur)} fmtDate={(d) => app.fmtDate(d)} />}

          <div className="flex flex-wrap gap-2">
            <PriorityBadge priority={goal.priority} />
            <Badge tone={goal.status === "completed" ? "success" : goal.status === "active" ? "accent" : "neutral"}>{goal.status}</Badge>
            {left !== null && <Badge tone={left < 0 && goal.status !== "completed" ? "danger" : "neutral"}>{left < 0 ? `${-left}d past target date` : left === 0 ? "Due today" : `${left}d left`}</Badge>}
            {goal.pinned && <Badge tone="accent" icon={<Pin className="h-3 w-3" />}>Pinned to widget</Badge>}
          </div>

          {active && (
            <Button variant="secondary" size="sm" icon={goal.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />} onClick={() => actions.pinGoal(goal.id, !goal.pinned)}>
              {goal.pinned ? "Unpin from widget" : "Pin to widget"}
            </Button>
          )}

          <section aria-label="Totals" className="grid grid-cols-3 gap-2 text-center">
            {[
              ["Contributions", p.contributionsMinor],
              ["Withdrawals", p.withdrawalsMinor],
              ["Adjustments", p.adjustmentsMinor],
            ].map(([l, v]) => (
              <div key={l as string} className="rounded-xl bg-surface p-3">
                <p className="text-label text-muted">{l}</p>
                <p className="text-body font-semibold tabular">{app.fmtMoney(v as number, cur)}</p>
              </div>
            ))}
          </section>

          <section aria-label="History">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-body font-semibold">Ledger</h3>
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => openTx(goal.id, "withdrawal")} disabled={goal.status === "archived"}>
                  Withdraw
                </Button>
                <Button size="sm" variant="ghost" onClick={() => openTx(goal.id, "adjustment")} disabled={goal.status === "archived"}>
                  Adjust
                </Button>
              </div>
            </div>
            {sorted.length === 0 ? (
              <EmptyState compact icon={<Plus className="h-5 w-5" />} title="No money recorded yet" description="Record your first contribution to start tracking." />
            ) : (
              <ul className="divide-y divide-line">
                {sorted.map((t) => {
                  const M = txMeta[t.type];
                  const isRev = !!t.reversesId;
                  const wasReversed = reversedIds.has(t.id);
                  const signed = t.type === "withdrawal" ? -t.amountMinor : t.amountMinor;
                  return (
                    <li key={t.id} className="flex items-center gap-3 py-2.5">
                      <M.icon className={cn("h-4 w-4 shrink-0", M.tone)} aria-hidden />
                      <div className="min-w-0 flex-1">
                        <p className={cn("truncate text-body", wasReversed && "text-muted line-through")}>{t.description || M.label}</p>
                        <p className="text-label text-muted">
                          {app.fmtDate(t.date)} · {isRev ? "Reversal" : M.label}
                          {wasReversed && " · reversed"}
                        </p>
                      </div>
                      <span className={cn("tabular text-body font-medium", signed < 0 ? "text-danger" : "text-success", wasReversed && "opacity-50")}>
                        {signed > 0 ? "+" : ""}
                        {app.fmtMoney(signed, cur)}
                      </span>
                      {!isRev && !wasReversed && (
                        <IconButton label="Reverse this entry" size="sm" onClick={() => setReverse(t)}>
                          <RotateCcw className="h-3.5 w-3.5" />
                        </IconButton>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section aria-label="Goal history">
            <h3 className="mb-2 text-body font-semibold">Goal history</h3>
            <ul className="space-y-1 text-label text-muted">
              {[...goal.events].reverse().map((e) => (
                <li key={e.id}>
                  {app.fmtStamp(e.at)} · {e.type}
                  {e.netMinor !== undefined && ` (saved ${app.fmtMoney(e.netMinor, cur)})`}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </Overlay>
      <ConfirmDialog
        open={!!reverse}
        onClose={() => setReverse(null)}
        title="Reverse this entry?"
        description="The original stays in the ledger. A reversing adjustment is added so your totals are corrected and the history stays honest."
        confirmLabel="Reverse"
        destructive
        onConfirm={() => {
          if (reverse) actions.reverseTransaction(reverse.id);
          setReverse(null);
        }}
      />
    </>
  );
}
