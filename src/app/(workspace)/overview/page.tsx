"use client";

import { CalendarPlus, ChevronRight, Flame, Plus, Sparkles, Trophy, Wallet } from "lucide-react";
import { QuickAdd } from "@/components/activities/quick-add";
import { StarterPacks } from "@/components/activities/starter-packs";
import { WeeklyReviewCard } from "@/components/insights/weekly-review";
import { ActivityRow } from "@/components/activities/activity-row";
import { STATUS_META } from "@/components/consistency/chain-calendar";
import { useUI } from "@/components/layout/ui-context";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { PaceNote } from "@/components/goals/goal-bits";
import { Badge, Card, EmptyState, ProgressBar, Ring } from "@/components/ui/misc";
import { useApp } from "@/hooks/use-app";
import { goalPace, txsForGoal } from "@/features/financial-goals/calc";
import { useDashboard } from "@/hooks/use-dashboard";
import { store } from "@/lib/store/store";
import { formatLongDate, greetingFor } from "@/lib/dates";

export default function OverviewPage() {
  const app = useApp();
  if (!app) return null;
  return <Overview app={app} />;
}

function Overview({ app }: { app: NonNullable<ReturnType<typeof useApp>> }) {
  const d = useDashboard(app);
  const ui = useUI();
  const name = app.state.profile.displayName.split(" ")[0];
  const m = STATUS_META[d.todayEval.status];

  return (
    <>
      <PageHeader
        title={`${greetingFor(app.hour)}${name ? `, ${name}` : ""}`}
        subtitle={formatLongDate(app.today)}
        actions={
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => ui.openActivityForm({ mode: "create" })}>
            Add activity
          </Button>
        }
      />

      <QuickAdd app={app} className="mb-6" />

      {d.isEmpty && (
        <Card className="mb-6 space-y-4 bg-accent/5 p-4 sm:p-6">
          <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-card">Welcome to Grow Rich</p>
              <p className="text-body text-muted">Type a line above to add your first activity, pick a routine below, or explore with clearly-labelled demo data first.</p>
            </div>
            <Button variant="secondary" icon={<Sparkles className="h-4 w-4" />} onClick={() => store.switchWorkspace("demo")}>
              Explore demo data
            </Button>
          </div>
          <StarterPacks app={app} />
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <WeeklyReviewCard app={app} />
          <Card className="p-4 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="flex items-center gap-4">
                <Ring value={d.percent} size={64} stroke={7} label="Today's completion" tone={d.percent === 100 ? "success" : "accent"}>
                  {d.percent}%
                </Ring>
                <div>
                  <h2 className="text-card">Today</h2>
                  <p className="text-body text-muted tabular">{d.total === 0 ? "Nothing scheduled" : `${d.done} of ${d.total} completed`}</p>
                </div>
              </div>
              <Badge tone={m.tone} icon={m.icon}>
                {m.label}
              </Badge>
            </div>
            {d.todays.length === 0 ? (
              <EmptyState icon={<CalendarPlus className="h-6 w-6" />} title="Your day is open." description="Add your first activity." action={<Button onClick={() => ui.openActivityForm({ mode: "create" })}>Add activity</Button>} />
            ) : (
              <ul className="-mx-2 space-y-0.5">
                {d.todays.map((o) => (
                  <li key={o.id}>
                    <ActivityRow app={app} o={o} highlight={d.next?.id === o.id} />
                  </li>
                ))}
              </ul>
            )}
            {d.next && d.next.date !== app.today && <p className="mt-3 text-body text-muted">Next up: {d.next.title} on {app.fmtDate(d.next.date, { weekday: true, year: false })} at {app.fmtTime(d.next.startTime)}</p>}
          </Card>

          <section aria-label="Personal goals">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-card">Personal goals</h2>
              <Button variant="ghost" size="sm" onClick={() => ui.openPersonalForm()}>
                New goal
              </Button>
            </div>
            {d.personal.length === 0 ? (
              <Card className="p-4 text-body text-muted">Every meaningful achievement starts somewhere.</Card>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {d.personal.slice(0, 4).map(({ goal, progress }) => (
                  <Card key={goal.id} interactive className="p-4" onClick={() => ui.openPersonalGoal(goal.id)}>
                    <p className="truncate text-body font-semibold">{goal.title}</p>
                    <p className="mb-2 text-label text-muted">{progress.label}</p>
                    <ProgressBar value={progress.percent} label={`${goal.title} progress`} />
                  </Card>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="min-w-0 space-y-6">
          <section aria-label="Financial goal">
            {d.goal && d.goalProgress ? (
              <Card interactive className="p-4 sm:p-6" onClick={() => ui.openFinancialGoal(d.goal!.id)}>
                <div className="mb-3 flex items-center justify-between">
                  <span className="flex items-center gap-2 text-label font-semibold uppercase tracking-wide text-muted">
                    <Wallet className="h-4 w-4" aria-hidden /> Top financial goal
                  </span>
                  <ChevronRight className="h-4 w-4 text-muted" aria-hidden />
                </div>
                <p className="text-card">{d.goal.title}</p>
                <p className="mt-2 text-section tabular">{app.fmtMoney(d.goalProgress.remainingMinor, d.goal.currency!)}</p>
                <p className="mb-3 text-label text-muted">remaining of {app.fmtMoney(d.goal.targetMinor!, d.goal.currency!)}</p>
                <ProgressBar value={d.goalProgress.percent} tone={d.goalProgress.reached ? "success" : "accent"} label={`${d.goal.title} progress`} height={10} />
                <p className="mt-2 text-label text-muted tabular">{d.goalProgress.percent}% saved{d.goal.deadline ? ` · by ${app.fmtDate(d.goal.deadline)}` : ""}</p>
                <PaceNote className="mt-2 flex flex-wrap items-center gap-2 text-label text-muted" pace={goalPace(d.goal, txsForGoal(app.state.transactions, d.goal.id), app.today)} fmt={(m) => app.fmtMoney(m, d.goal!.currency!)} fmtDate={(x) => app.fmtDate(x)} />
              </Card>
            ) : (
              <Card className="p-4 sm:p-6">
                <EmptyState compact icon={<Wallet className="h-5 w-5" />} title="Give your next big purchase a destination." action={<Button size="sm" onClick={() => ui.openFinancialForm()}>Create financial goal</Button>} />
              </Card>
            )}
          </section>

          <Card interactive className="p-4 sm:p-6" onClick={() => ui.openChain()}>
            <div className="mb-3 flex items-center justify-between">
              <span className="flex items-center gap-2 text-label font-semibold uppercase tracking-wide text-muted">
                <Flame className="h-4 w-4 text-warning" aria-hidden /> Consistency
              </span>
              <ChevronRight className="h-4 w-4 text-muted" aria-hidden />
            </div>
            <p className="text-figure tabular">
              {d.stats.currentStreak}
              <span className="ml-1 text-body font-normal text-muted">day streak</span>
            </p>
            <p className="text-body text-muted">
              {d.stats.longestStreak > 0 ? `Longest: ${d.stats.longestStreak} · ` : ""}
              {d.stats.completionRate !== null ? `${d.stats.completionRate}% of scored days green` : "Your consistency calendar will begin as you complete your commitments."}
            </p>
          </Card>

          {d.achievements.length > 0 && (
            <Card className="p-4 sm:p-6">
              <h2 className="mb-3 flex items-center gap-2 text-label font-semibold uppercase tracking-wide text-muted">
                <Trophy className="h-4 w-4" aria-hidden /> Recent achievements
              </h2>
              <ul className="space-y-2 text-body">
                {d.achievements.map((a, i) => (
                  <li key={i} className="flex items-baseline justify-between gap-3">
                    <span>{a.text}</span>
                    <span className="shrink-0 text-label text-muted">{app.fmtStamp(a.at)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
