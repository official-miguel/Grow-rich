"use client";

import { BarChart3, CalendarDays, Check, ChevronRight, Flame, LayoutGrid, Moon, PanelBottomOpen, Plus, Settings, Sparkles, Target, Trophy, Wallet } from "lucide-react";
import { QuickAdd } from "@/components/activities/quick-add";
import { RescheduleMenu, useCompleteHandler } from "@/components/activities/activity-row";
import { DayPlan } from "@/components/activities/day-plan";
import { StarterPacks } from "@/components/activities/starter-packs";
import { GoalCard, FINANCIAL_GRADIENT, PERSONAL_GRADIENT } from "@/components/goals/goal-card";
import { PaceNote } from "@/components/goals/goal-bits";
import { WeeklyReviewCard } from "@/components/insights/weekly-review";
import { STATUS_META } from "@/components/consistency/chain-calendar";
import { restCheck } from "@/components/consistency/rest-day-dialog";
import { useUI } from "@/components/layout/ui-context";
import { Button, IconButton } from "@/components/ui/button";
import { Eyebrow, JumpChips, SectionHeader, TINT } from "@/components/ui/app-bits";
import { Badge, Card, EmptyState, Ring } from "@/components/ui/misc";
import { deadlineMs } from "@/features/activities/schedule";
import { REST_LABEL, restDayOn } from "@/features/rest-days/rest";
import { goalPace, txsForGoal } from "@/features/financial-goals/calc";
import { useApp, type AppView } from "@/hooks/use-app";
import { useActions } from "@/hooks/use-actions";
import { useDashboard, type Dashboard } from "@/hooks/use-dashboard";
import { setWidgetPrefs } from "@/hooks/use-widget-prefs";
import { greetingFor, formatLongDate } from "@/lib/dates";
import { store } from "@/lib/store/store";
import type { Occurrence } from "@/types";

export default function OverviewPage() {
  const app = useApp();
  if (!app) return null;
  return <Overview app={app} />;
}

function Overview({ app }: { app: AppView }) {
  const d = useDashboard(app);
  const ui = useUI();
  const m = STATUS_META[d.todayEval.status];

  return (
    <>
      <Greeting app={app} />
      <QuickAdd app={app} className="mb-5" />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-7">
          <FocusHero app={app} d={d} />

          {d.isEmpty && (
            <Card className="space-y-4 bg-accent/5 p-4 sm:p-6">
              <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-card">Welcome to Grow Rich</p>
                  <p className="text-body text-muted">Type or say a line above, pick a routine below, or explore with clearly-labelled demo data first.</p>
                </div>
                <Button variant="secondary" icon={<Sparkles className="h-4 w-4" />} onClick={() => store.switchWorkspace("demo")}>
                  Explore demo data
                </Button>
              </div>
              <StarterPacks app={app} />
            </Card>
          )}

          <section aria-label="Your spaces">
            <SectionHeader title="Your spaces" />
            <JumpChips
              items={[
                { href: "/activities", label: "Plan", icon: CalendarDays, tint: TINT.blue },
                { href: "/goals", label: "Goals", icon: Target, tint: TINT.violet },
                { href: "/chain", label: "My Chain", icon: Flame, tint: TINT.amber, dot: d.todayEval.status === "red" },
                { href: "/insights", label: "Insights", icon: BarChart3, tint: TINT.cyan },
                { href: "/settings", label: "Settings", icon: Settings, tint: TINT.magenta },
              ]}
            />
          </section>

          <section aria-label="Today">
            <SectionHeader title="Today" href="/activities" />
            {d.todays.length === 0 ? (
              <Card className="p-2">
                <EmptyState icon={<CalendarDays className="h-6 w-6" />} title="Your day is open." description="Type or say what you want to do." action={<Button onClick={ui.openQuickAdd}>Add something</Button>} />
              </Card>
            ) : (
              <DayPlan app={app} items={d.todays} />
            )}
            {d.next && d.next.date !== app.today && (
              <p className="mt-3 text-body text-muted">
                Next up: {d.next.title} on {app.fmtDate(d.next.date, { weekday: true, year: false })} at {app.fmtTime(d.next.startTime)}
              </p>
            )}
          </section>

          <WeeklyReviewCard app={app} />
        </div>

        <div className="min-w-0 space-y-7">
          <section aria-label="Goals">
            <SectionHeader title="Goals" href="/goals" />
            <GoalCards app={app} d={d} />
          </section>

          <Card interactive className="p-4 sm:p-5" onClick={() => ui.openChain()}>
            <div className="mb-3 flex items-center justify-between">
              <Eyebrow className="flex items-center gap-2">
                <Flame className="h-4 w-4 text-warning" aria-hidden /> Consistency
              </Eyebrow>
              <ChevronRight className="h-4 w-4 text-muted" aria-hidden />
            </div>
            <div className="flex items-end justify-between gap-3">
              <p className="text-figure tabular">
                {d.stats.currentStreak}
                <span className="ml-1 text-body font-normal text-muted">day streak</span>
              </p>
              <Badge tone={m.tone} icon={m.icon}>
                Today: {m.label}
              </Badge>
            </div>
            <p className="mt-1 text-body text-muted">
              {d.stats.longestStreak > 0 ? `Longest: ${d.stats.longestStreak} · ` : ""}
              {d.stats.completionRate !== null ? `${d.stats.completionRate}% of scored days green` : "Your consistency calendar will begin as you complete your commitments."}
            </p>
            {restCheck(app, app.today).ok && (
              <button
                type="button"
                className="mt-3 inline-flex items-center gap-1.5 text-body font-semibold text-accent-ink hover:underline"
                onClick={(e) => {
                  e.stopPropagation();
                  ui.openRestDay(app.today);
                }}
              >
                <Moon className="h-4 w-4" aria-hidden /> Take a rest day
              </button>
            )}
          </Card>

          {d.achievements.length > 0 && (
            <Card className="p-4 sm:p-5">
              <Eyebrow className="mb-3 flex items-center gap-2">
                <Trophy className="h-4 w-4" aria-hidden /> Recent wins
              </Eyebrow>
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

/* ------------------------------------------------------------------ greeting */

function Greeting({ app }: { app: AppView }) {
  const { openMore, openActivityForm } = useUI();
  const name = app.state.profile.displayName.split(" ")[0];
  const greeting = greetingFor(app.hour);
  return (
    <div className="mb-4 flex items-start justify-between gap-3 md:mb-6">
      <div className="min-w-0">
        {name ? (
          <>
            <p className="text-body text-muted" aria-hidden>
              {greeting},
            </p>
            <h1 className="wordmark text-[48px] leading-[1.02] md:text-[60px]">
              <span className="sr-only">{greeting}, </span>
              {name}
            </h1>
          </>
        ) : (
          <>
            <p className="eyebrow text-muted">{formatLongDate(app.today)}</p>
            <h1 className="mt-1 text-title">{greeting}</h1>
          </>
        )}
        {name && <p className="mt-0.5 text-label text-muted">{formatLongDate(app.today)}</p>}
      </div>
      <div className="flex items-center gap-2 md:hidden">
        <IconButton label="More" className="h-11 w-11 bg-surface" onClick={openMore}>
          <LayoutGrid className="h-5 w-5" />
        </IconButton>
        <IconButton label="Compact widget" className="h-11 w-11 bg-surface" onClick={() => setWidgetPrefs({ mode: "widget" })}>
          <PanelBottomOpen className="h-5 w-5" />
        </IconButton>
      </div>
      <div className="hidden md:block">
        <Button variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => openActivityForm({ mode: "create" })}>
          Full form
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ hero */

/** The one thing to do now, on the brand ink: finish it, move it, or add something. */
function FocusHero({ app, d }: { app: AppView; d: Dashboard }) {
  const { openQuickAdd } = useUI();
  const actions = useActions();
  const complete = useCompleteHandler(app, "manual");
  const doneIds = new Set(app.state.completions.map((c) => c.occurrenceId));
  const open = d.todays.filter((o) => o.state === "scheduled" && !doneIds.has(o.id) && app.nowMs <= deadlineMs(o)).sort((a, b) => a.startTime.localeCompare(b.startTime));
  const focus: Occurrence | undefined = open[0];
  const restToday = restDayOn(app.state.profile.restDays, app.today);
  if (restToday) {
    return (
      <section aria-label="Today's focus" className="ink-card rounded-[28px] p-5 shadow-float md:p-6">
        <span className="ink-fx" aria-hidden />
        <div className="relative z-10 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="eyebrow text-accent">Rest day · {REST_LABEL[restToday.reason]}</p>
            <h2 className="mt-2 text-[26px] font-bold leading-8 tracking-tight md:text-[30px] md:leading-9">Rest up</h2>
            <p className="mt-1 text-body text-white/65">Required activities don&apos;t count today, so your chain is safe. Anything you do still counts as done.</p>
          </div>
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-white/10 text-white">
            <Moon className="h-7 w-7" aria-hidden />
          </span>
        </div>
        <div className="relative z-10 mt-5 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => actions.cancelRestDay(app.today)} className="inline-flex h-11 items-center gap-2 rounded-full bg-white/10 px-5 text-body font-semibold text-white transition-colors hover:bg-white/20">
            Cancel rest day
          </button>
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-label font-semibold">
            <Flame className="h-4 w-4 text-accent" aria-hidden /> {d.stats.currentStreak} day streak, safe
          </span>
        </div>
      </section>
    );
  }
  const detail = focus ? [focus.endTime ? `until ${app.fmtTime(focus.endTime)}` : "", focus.location, focus.required ? "Required" : "Optional"].filter(Boolean).join(" · ") : "";

  return (
    <section aria-label="Today's focus" className="ink-card rounded-[28px] p-5 shadow-float md:p-6">
      <span className="ink-fx" aria-hidden />
      <div className="relative z-10 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="eyebrow text-accent">{focus ? `Next up · ${app.fmtTime(focus.startTime)}` : d.total ? "All clear" : "Today's focus"}</p>
          <h2 className="mt-2 text-[26px] font-bold leading-8 tracking-tight md:text-[30px] md:leading-9">{focus ? focus.title : d.total ? "You're done for today" : "Build your day in one line"}</h2>
          <p className="mt-1 text-body text-white/65">{focus ? detail : d.total ? "Everything scheduled is complete. Nicely done." : "Type or say what you want to do. Gym at 6pm, call the bank tomorrow…"}</p>
        </div>
        <Ring value={d.percent} size={64} stroke={6} label="Today's completion" onInk>
          {d.percent}%
        </Ring>
      </div>
      <div className="relative z-10 mt-5 flex flex-wrap items-center gap-2">
        {focus ? (
          <>
            <button type="button" onClick={() => complete(focus)} className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-5 text-body font-semibold text-[#0A0A0A] transition-transform active:scale-[0.98]">
              <Check className="h-4 w-4" strokeWidth={3} aria-hidden /> Mark done
            </button>
            <RescheduleMenu app={app} o={focus} onInk />
          </>
        ) : (
          <button type="button" onClick={openQuickAdd} className="inline-flex h-11 items-center gap-2 rounded-full bg-accent px-5 text-body font-semibold text-accent-fg transition-transform active:scale-[0.98]">
            <Plus className="h-4 w-4" strokeWidth={3} aria-hidden /> {d.total ? "Add something" : "Build my day"}
          </button>
        )}
        <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-label font-semibold">
          <Flame className="h-4 w-4 text-accent" aria-hidden /> {d.stats.currentStreak} day streak
        </span>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ goals as cards */

function GoalCards({ app, d }: { app: AppView; d: Dashboard }) {
  const ui = useUI();
  const cards: React.ReactNode[] = [];

  if (d.goal && d.goalProgress) {
    const g = d.goal;
    const pace = goalPace(g, txsForGoal(app.state.transactions, g.id), app.today);
    const tag = { reached: "Reached", no_deadline: "Saving", on_track: "On track", behind: "Behind", overdue: "Past date" }[pace.status];
    cards.push(
      <GoalCard
        key={g.id}
        tag={tag}
        eyebrow={g.category}
        title={g.title}
        line={`${app.fmtMoney(g.targetMinor! - d.goalProgress.remainingMinor, g.currency!)} of ${app.fmtMoney(g.targetMinor!, g.currency!)}`}
        percent={d.goalProgress.percent}
        gradient={FINANCIAL_GRADIENT}
        onClick={() => ui.openFinancialGoal(g.id)}
        footer={<PaceNote pace={pace} fmt={(m) => app.fmtMoney(m, g.currency!)} fmtDate={(x) => app.fmtDate(x)} className="mt-2 flex flex-wrap items-center gap-2 text-label text-muted" />}
      />,
    );
  }
  for (const { goal, progress } of d.personal.slice(0, 4)) {
    cards.push(
      <GoalCard
        key={goal.id}
        tag={progress.done ? "Done" : goal.measurement ?? "Goal"}
        eyebrow={goal.category}
        title={goal.title}
        line={progress.label}
        percent={progress.percent}
        gradient={PERSONAL_GRADIENT}
        onClick={() => ui.openPersonalGoal(goal.id)}
      />,
    );
  }

  if (cards.length === 0) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
        <Card className="p-2">
          <EmptyState compact icon={<Wallet className="h-5 w-5" />} title="Give your next big purchase a destination." action={<Button size="sm" onClick={() => ui.openFinancialForm()}>Create financial goal</Button>} />
        </Card>
        <Card className="p-2">
          <EmptyState compact icon={<Target className="h-5 w-5" />} title="Every meaningful achievement starts somewhere." action={<Button size="sm" variant="secondary" onClick={() => ui.openPersonalForm()}>New personal goal</Button>} />
        </Card>
      </div>
    );
  }
  return <div className="hide-scrollbar -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:scroll-px-0 md:px-0 lg:flex-col lg:overflow-visible">{cards}</div>;
}
