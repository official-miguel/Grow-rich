"use client";

import { CalendarPlus, ChevronLeft, ChevronRight, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ActivityRow } from "@/components/activities/activity-row";
import { DayPlan } from "@/components/activities/day-plan";
import { QuickAdd } from "@/components/activities/quick-add";
import { useUI } from "@/components/layout/ui-context";
import { PageHeader } from "@/components/layout/page-header";
import { Button, IconButton } from "@/components/ui/button";
import { Segmented } from "@/components/ui/form";
import { Card, EmptyState } from "@/components/ui/misc";
import { useActions } from "@/hooks/use-actions";
import { useApp, type AppView } from "@/hooks/use-app";
import { occurrencesBetween } from "@/lib/services/activity-service";
import { addDays, endOfMonth, formatLongDate, monthName, parseDate, startOfMonth, startOfWeek, weekdayName, eachDay } from "@/lib/dates";
import { cn } from "@/lib/cn";

type View = "day" | "week" | "month" | "list";

export default function ActivitiesPage() {
  const app = useApp();
  if (!app) return null;
  return <Activities app={app} />;
}

function Activities({ app }: { app: AppView }) {
  const ui = useUI();
  const actions = useActions();
  const [view, setView] = useState<View>("day");
  const [date, setDate] = useState(app.today);
  const [query, setQuery] = useState("");
  const [days, setDays] = useState(30);

  useEffect(() => {
    try {
      const v = localStorage.getItem("pf:v1:activities-view") as View | null;
      if (v) setView(v);
    } catch {
      /* ignore */
    }
  }, []);
  const changeView = (v: View) => {
    setView(v);
    try {
      localStorage.setItem("pf:v1:activities-view", v);
    } catch {
      /* ignore */
    }
  };

  const ws = app.state.profile.weekStart;
  const range = useMemo(() => {
    if (view === "day") return [date, date] as const;
    if (view === "week") {
      const s = startOfWeek(date, ws);
      return [s, addDays(s, 6)] as const;
    }
    if (view === "month") return [startOfWeek(startOfMonth(date), ws), addDays(startOfWeek(endOfMonth(date), ws), 6)] as const;
    return [app.today, addDays(app.today, days)] as const;
  }, [view, date, ws, app.today, days]);

  useEffect(() => {
    actions.ensureThrough(range[1]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range[1]]);

  const items = useMemo(() => occurrencesBetween(app.state, range[0], range[1]), [app.state, range]);
  const q = query.trim().toLowerCase();
  const filtered = q ? items.filter((o) => (o.title + " " + o.location + " " + o.description).toLowerCase().includes(q)) : items;

  const step = (dir: -1 | 1) => {
    if (view === "day") setDate(addDays(date, dir));
    else if (view === "week") setDate(addDays(date, 7 * dir));
    else if (view === "month") setDate(startOfMonth(addDays(startOfMonth(date), dir < 0 ? -1 : 32)));
  };

  const heading =
    view === "day" ? formatLongDate(date) : view === "week" ? `${app.fmtDate(range[0], { year: false })} – ${app.fmtDate(range[1])}` : view === "month" ? `${monthName(parseDate(date).m)} ${parseDate(date).y}` : "Upcoming";

  return (
    <>
      <PageHeader
        eyebrow="Plan"
        title="Activities"
        subtitle="Your scheduled commitments, in order."
        actions={
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => ui.openActivityForm({ mode: "create", date })}>
            Add activity
          </Button>
        }
      />
      <QuickAdd app={app} className="mb-4" />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label="View"
          value={view}
          onChange={changeView}
          options={[
            { value: "day", label: "Day" },
            { value: "week", label: "Week" },
            { value: "month", label: "Month" },
            { value: "list", label: "List" },
          ]}
        />
        <div className="flex items-center gap-1">
          {view !== "list" && (
            <>
              <Button size="sm" variant="ghost" onClick={() => setDate(app.today)}>
                Today
              </Button>
              <IconButton label="Previous" onClick={() => step(-1)}>
                <ChevronLeft className="h-5 w-5" />
              </IconButton>
              <IconButton label="Next" onClick={() => step(1)}>
                <ChevronRight className="h-5 w-5" />
              </IconButton>
            </>
          )}
        </div>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h2 className="text-[22px] font-bold leading-8 tracking-tight">{heading}</h2>
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input aria-label="Search activities" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" className="h-10 w-full rounded-full border border-line bg-bg pl-9 pr-4 text-body focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25" />
        </div>
      </div>

      {view === "day" && <DayList app={app} items={filtered} date={date} q={q} />}
      {view === "week" && (
        <div className="grid gap-3 md:grid-cols-7">
          {eachDay(range[0], range[1]).map((d) => {
            const list = filtered.filter((o) => o.date === d);
            return (
              <Card key={d} className={cn("p-3", d === app.today && "border-accent ring-2 ring-accent/40")}>
                <button className="mb-2 flex w-full items-baseline justify-between text-left" onClick={() => { setDate(d); changeView("day"); }}>
                  <span className="text-body font-semibold">{weekdayName(new Date(d + "T00:00:00Z").getUTCDay(), true)}</span>
                  <span className="text-label text-muted tabular">{parseDate(d).d}</span>
                </button>
                {list.length === 0 ? <p className="text-label text-muted">—</p> : <ul className="space-y-1">{list.map((o) => <li key={o.id}><ActivityRow app={app} o={o} compact /></li>)}</ul>}
              </Card>
            );
          })}
        </div>
      )}
      {view === "month" && <MonthGrid app={app} items={filtered} range={range} cursor={date} onPick={(d) => { setDate(d); changeView("day"); }} />}
      {view === "list" && (
        <>
          <ListView app={app} items={filtered} q={q} />
          <div className="mt-4 flex justify-center">
            <Button variant="secondary" onClick={() => setDays((n) => n + 30)}>
              Show 30 more days
            </Button>
          </div>
        </>
      )}
    </>
  );
}

function DayList({ app, items, date, q }: { app: AppView; items: ReturnType<typeof occurrencesBetween>; date: string; q: string }) {
  const ui = useUI();
  if (items.length === 0) {
    return (
      <Card className="p-6">
        {q ? (
          <EmptyState icon={<Search className="h-6 w-6" />} title="No matches" description={`Nothing matches “${q}” on this day.`} />
        ) : (
          <EmptyState icon={<CalendarPlus className="h-6 w-6" />} title="Your day is open." description="Add your first activity." action={<Button onClick={() => ui.openActivityForm({ mode: "create", date })}>Add activity</Button>} />
        )}
      </Card>
    );
  }
  return <DayPlan app={app} items={items} footer={date === app.today} />;
}

function ListView({ app, items, q }: { app: AppView; items: ReturnType<typeof occurrencesBetween>; q: string }) {
  const ui = useUI();
  const groups = new Map<string, typeof items>();
  for (const o of items) groups.set(o.date, [...(groups.get(o.date) ?? []), o]);
  if (groups.size === 0) {
    return (
      <Card className="p-6">
        {q ? <EmptyState icon={<Search className="h-6 w-6" />} title="No matches" description={`Nothing matches “${q}”.`} /> : <EmptyState icon={<CalendarPlus className="h-6 w-6" />} title="Your day is open." description="Add your first activity." action={<Button onClick={() => ui.openActivityForm({ mode: "create" })}>Add activity</Button>} />}
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      {Array.from(groups).map(([d, list]) => (
        <section key={d} aria-label={d === app.today ? "Today" : formatLongDate(d)}>
          <h3 className="mb-2 text-[17px] font-bold tracking-tight">{d === app.today ? "Today" : formatLongDate(d)}</h3>
          <DayPlan app={app} items={list} footer={false} />
        </section>
      ))}
    </div>
  );
}

function MonthGrid({ app, items, range, cursor, onPick }: { app: AppView; items: ReturnType<typeof occurrencesBetween>; range: readonly [string, string]; cursor: string; onPick: (d: string) => void }) {
  const ws = app.state.profile.weekStart;
  const order = [0, 1, 2, 3, 4, 5, 6].map((i) => (ws + i) % 7);
  return (
    <Card className="p-3">
      <div className="mb-1 grid grid-cols-7 gap-1 text-center text-label text-muted">{order.map((d) => <div key={d}>{weekdayName(d, true)}</div>)}</div>
      <div className="grid grid-cols-7 gap-1">
        {eachDay(range[0], range[1]).map((d) => {
          const list = items.filter((o) => o.date === d && o.state !== "cancelled" && o.state !== "rescheduled");
          const inMonth = parseDate(d).m === parseDate(cursor).m;
          return (
            <button key={d} onClick={() => onPick(d)} aria-label={`${formatLongDate(d)}: ${list.length} activities`} className={cn("flex min-h-[64px] flex-col items-start rounded-2xl border border-line p-1.5 text-left transition-colors hover:bg-surface sm:min-h-[84px]", !inMonth && "opacity-40", d === app.today && "border-accent bg-accent/5")}>
              <span className={cn("tabular text-label font-medium", d === app.today && "rounded-full bg-accent px-1.5 text-accent-fg")}>{parseDate(d).d}</span>
              <span className="mt-auto hidden w-full space-y-0.5 sm:block">
                {list.slice(0, 2).map((o) => (
                  <span key={o.id} className="block truncate rounded bg-accent/10 px-1 text-[11px] text-accent-ink">{o.title}</span>
                ))}
                {list.length > 2 && <span className="block text-[11px] text-muted">+{list.length - 2} more</span>}
              </span>
              {list.length > 0 && <span className="mt-auto text-[11px] font-medium text-accent-ink sm:hidden">{list.length}</span>}
            </button>
          );
        })}
      </div>
    </Card>
  );
}
