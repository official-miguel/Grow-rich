"use client";

import { Plus, Target, Wallet } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { MoneyGoalCard, PersonalGoalCard } from "@/components/goals/goal-views";
import { PageHeader } from "@/components/layout/page-header";
import { useUI } from "@/components/layout/ui-context";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/form";
import { Card, EmptyState } from "@/components/ui/misc";
import { financialProgress, PRIORITY_RANK, selectWidgetGoal, txsForGoal } from "@/features/financial-goals/calc";
import { personalProgress } from "@/features/personal-goals/progress";
import { useApp, type AppView } from "@/hooks/use-app";
import type { Goal } from "@/types";

type Kind = "all" | "money" | "personal";
type Status = "active" | "completed" | "archived";

export default function GoalsPage() {
  const app = useApp();
  if (!app) return null;
  return <Page app={app} />;
}

const inStatus = (g: Goal, s: Status) => (s === "active" ? g.status === "active" || g.status === "paused" : g.status === s);
const sortGoals = (a: Goal, b: Goal) => Number(!!b.pinned) - Number(!!a.pinned) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999");

function Page({ app }: { app: AppView }) {
  const ui = useUI();
  const [kind, setKindState] = useState<Kind>("all");
  const [status, setStatus] = useState<Status>("active");

  // /goals?type=money or ?type=personal (the old Money and Personal pages redirect here).
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("type");
    if (t === "money" || t === "personal") setKindState(t);
  }, []);
  const setKind = (k: Kind) => {
    setKindState(k);
    window.history.replaceState(null, "", k === "all" ? "/goals" : `/goals?type=${k}`);
  };

  const money = useMemo(() => app.state.goals.filter((g) => g.kind === "financial"), [app.state.goals]);
  const personal = useMemo(() => app.state.goals.filter((g) => g.kind === "personal"), [app.state.goals]);
  const widgetGoal = selectWidgetGoal(money);
  const shownMoney = money.filter((g) => inStatus(g, status)).sort(sortGoals);
  const shownPersonal = personal.filter((g) => inStatus(g, status)).sort(sortGoals);
  const activeMoney = money.filter((g) => g.status === "active");
  const activePersonal = personal.filter((g) => g.status === "active");

  // Money is never added across currencies: one line per currency.
  const totals = new Map<string, { saved: number; target: number }>();
  for (const g of activeMoney) {
    const p = financialProgress(g.targetMinor!, txsForGoal(app.state.transactions, g.id));
    const t = totals.get(g.currency!) ?? { saved: 0, target: 0 };
    totals.set(g.currency!, { saved: t.saved + p.netMinor, target: t.target + g.targetMinor! });
  }
  const avgPersonal = activePersonal.length ? Math.round(activePersonal.reduce((s, g) => s + personalProgress(g, app.state.progress).percent, 0) / activePersonal.length) : 0;
  const donePersonal = personal.filter((g) => g.status === "completed").length;

  const none = money.length + personal.length === 0;
  const showMoney = kind !== "personal";
  const showPersonal = kind !== "money";
  const moneyCards = shownMoney.map((g) => <MoneyGoalCard key={g.id} app={app} g={g} onWidget={widgetGoal?.id === g.id} />);
  const personalCards = shownPersonal.map((g) => <PersonalGoalCard key={g.id} app={app} g={g} />);
  const nothingHere = (showMoney ? shownMoney.length : 0) + (showPersonal ? shownPersonal.length : 0) === 0;

  return (
    <>
      <PageHeader
        eyebrow="Goals"
        title="Goals"
        subtitle="Money goals you save toward, and personal goals you work toward. Both live here."
        actions={
          <Button icon={<Plus className="h-4 w-4" />} onClick={ui.openGoalChooser}>
            New goal
          </Button>
        }
      />

      {none ? (
        <Card className="p-6">
          <EmptyState
            icon={<Target className="h-6 w-6" />}
            title="Start with one goal."
            description="Pick money if you are saving toward an amount, or personal for anything else."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button icon={<Wallet className="h-4 w-4" />} onClick={() => ui.openFinancialForm()}>
                  Money goal
                </Button>
                <Button variant="secondary" icon={<Target className="h-4 w-4" />} onClick={() => ui.openPersonalForm()}>
                  Personal goal
                </Button>
              </div>
            }
          />
        </Card>
      ) : (
        <>
          <div className="mb-5 grid gap-3 sm:grid-cols-2">
            <button type="button" onClick={() => setKind(kind === "money" ? "all" : "money")} aria-pressed={kind === "money"} className="ink-card rounded-3xl p-5 text-left shadow-float transition-transform active:scale-[0.99]">
              <span className="ink-fx" aria-hidden />
              <span className="relative z-10 flex items-center gap-2">
                <Wallet className="h-4 w-4 text-accent" aria-hidden />
                <span className="eyebrow text-accent">Money</span>
                <span className="ml-auto text-label text-white/60">{activeMoney.length} active</span>
              </span>
              {totals.size === 0 ? (
                <span className="relative z-10 mt-2 block text-body text-white/65">No money goals yet.</span>
              ) : (
                Array.from(totals).map(([cur, t], i) => (
                  <span key={cur} className={i === 0 ? "relative z-10 mt-2 block" : "relative z-10 block"}>
                    <span className={i === 0 ? "block whitespace-nowrap text-[28px] font-bold leading-9 tracking-tight tabular" : "block whitespace-nowrap text-body font-semibold tabular"}>{app.fmtMoney(t.saved, cur)}</span>
                    {i === 0 && <span className="block text-label text-white/65 tabular">saved of {app.fmtMoney(t.target, cur)}</span>}
                  </span>
                ))
              )}
            </button>
            <button type="button" onClick={() => setKind(kind === "personal" ? "all" : "personal")} aria-pressed={kind === "personal"} className="rounded-3xl bg-gradient-to-br from-[#0A0A0A] via-[#2A1F66] to-[#7C5CFF] p-5 text-left text-white shadow-float transition-transform active:scale-[0.99]">
              <span className="flex items-center gap-2">
                <Target className="h-4 w-4 text-white" aria-hidden />
                <span className="eyebrow text-white/90">Personal</span>
                <span className="ml-auto text-label text-white/60">{activePersonal.length} active</span>
              </span>
              <span className="mt-2 block text-[28px] font-bold leading-9 tracking-tight tabular">{avgPersonal}%</span>
              <span className="block text-label text-white/70">average progress{donePersonal > 0 ? ` · ${donePersonal} done` : ""}</span>
            </button>
          </div>

          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <Segmented
              label="Type of goal"
              value={kind}
              onChange={setKind}
              options={[
                { value: "all", label: `All (${money.length + personal.length})` },
                { value: "money", label: `Money (${money.length})` },
                { value: "personal", label: `Personal (${personal.length})` },
              ]}
            />
            <Segmented
              label="Status"
              size="sm"
              value={status}
              onChange={setStatus}
              options={[
                { value: "active", label: "Active" },
                { value: "completed", label: "Completed" },
                { value: "archived", label: "Archived" },
              ]}
            />
          </div>

          {nothingHere ? (
            <Card className="p-6">
              <EmptyState
                icon={<Target className="h-6 w-6" />}
                title={`No ${status} ${kind === "all" ? "" : kind + " "}goals`.replace("  ", " ")}
                description={status === "active" ? "Add one and it shows up here." : "Goals you finish or archive are kept here."}
                action={status === "active" ? <Button onClick={ui.openGoalChooser}>New goal</Button> : undefined}
              />
            </Card>
          ) : (
            <div className="space-y-8">
              {showMoney && shownMoney.length > 0 && (
                <Group icon={<Wallet className="h-4 w-4" />} title="Money goals" count={shownMoney.length} showHeader={kind === "all"} onAdd={() => ui.openFinancialForm()} addLabel="Add money goal">
                  {moneyCards}
                </Group>
              )}
              {showPersonal && shownPersonal.length > 0 && (
                <Group icon={<Target className="h-4 w-4" />} title="Personal goals" count={shownPersonal.length} showHeader={kind === "all"} onAdd={() => ui.openPersonalForm()} addLabel="Add personal goal">
                  {personalCards}
                </Group>
              )}
            </div>
          )}
        </>
      )}
    </>
  );
}

function Group({ icon, title, count, showHeader, onAdd, addLabel, children }: { icon: ReactNode; title: string; count: number; showHeader: boolean; onAdd: () => void; addLabel: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      {showHeader && (
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-[20px] font-bold tracking-tight">
            <span className="text-muted">{icon}</span>
            {title}
            <span className="text-body font-medium text-muted">{count}</span>
          </h2>
          <Button size="sm" variant="ghost" icon={<Plus className="h-4 w-4" />} onClick={onAdd}>
            {addLabel}
          </Button>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{children}</div>
    </section>
  );
}
