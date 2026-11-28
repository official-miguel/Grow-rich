"use client";

import { Check, ChevronLeft, ChevronRight, Clock, Minus, Moon, X, Flame } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { IconButton, Button } from "@/components/ui/button";
import { Badge, Card, type Tone } from "@/components/ui/misc";
import { useUI } from "@/components/layout/ui-context";
import { useActions } from "@/hooks/use-actions";
import type { AppView } from "@/hooks/use-app";
import { REST_TINT, RestBlock } from "@/components/consistency/rest-day-dialog";
import { restDayOn } from "@/features/rest-days/rest";
import { chainStats, evaluateDate, evaluateRange } from "@/lib/services/consistency-service";
import { addDays, endOfMonth, formatLongDate, monthName, parseDate, startOfMonth, startOfWeek, weekdayName } from "@/lib/dates";
import { cn } from "@/lib/cn";
import type { DayEvaluation, DayStatus } from "@/types";

export const STATUS_META: Record<DayStatus, { label: string; tone: Tone; cell: string; icon: React.ReactNode }> = {
  green: { label: "Completed", tone: "success", cell: "bg-success/15 text-success border-success/30", icon: <Check className="h-3.5 w-3.5" strokeWidth={3} /> },
  red: { label: "Missed", tone: "danger", cell: "bg-danger/15 text-danger border-danger/30", icon: <X className="h-3.5 w-3.5" strokeWidth={3} /> },
  pending: { label: "In progress", tone: "warning", cell: "bg-warning/15 text-warning border-warning/30", icon: <Clock className="h-3.5 w-3.5" /> },
  neutral: { label: "Nothing required", tone: "neutral", cell: "bg-surface text-muted border-transparent", icon: <Minus className="h-3.5 w-3.5" /> },
  future: { label: "Upcoming", tone: "neutral", cell: "bg-transparent text-muted/70 border-dashed border-line", icon: null },
};

/** A declared rest day, shown in place of the day's own status. */
export const REST_META = { label: "Rest day", tone: "neutral" as Tone, cell: "border-[#7C5CFF]/30 bg-[#7C5CFF]/10 text-[#7C5CFF]", icon: <Moon className="h-3.5 w-3.5" /> };

export function StreakStats({ app }: { app: AppView }) {
  const st = useMemo(() => chainStats(app.state, app.nowMs), [app.state, app.nowMs]);
  const tiles = [
    { label: "Longest streak", value: `${st.longestStreak}`, unit: st.longestStreak === 1 ? "day" : "days" },
    { label: "Green days", value: `${st.greenDays}`, unit: "" },
    { label: "Red days", value: `${st.redDays}`, unit: "" },
    { label: "Completion rate", value: st.completionRate === null ? "—" : `${st.completionRate}`, unit: st.completionRate === null ? "" : "%" },
  ];
  return (
    <div className="space-y-3">
      <div className="ink-card rounded-3xl p-5 shadow-float">
        <span className="ink-fx" aria-hidden />
        <p className="eyebrow relative z-10 flex items-center gap-2 text-accent">
          <Flame className="h-4 w-4" aria-hidden /> Current streak
        </p>
        <p className="relative z-10 mt-2 text-[56px] font-bold leading-none tracking-tight tabular">
          {st.currentStreak}
          <span className="ml-2 text-[18px] font-semibold text-white/60">{st.currentStreak === 1 ? "day" : "days"}</span>
        </p>
        <p className="relative z-10 mt-2 text-body text-white/65">{st.currentStreak > 0 ? "Every required activity, every day. Keep the chain green." : "Complete every required activity in a day to start your chain."}</p>
      </div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map((i) => (
          <div key={i.label} className="rounded-2xl bg-surface p-4">
            <dt className="eyebrow text-[10px] text-muted">{i.label}</dt>
            <dd className="mt-1 text-section tabular">
              {i.value}
              {i.unit && <span className="ml-1 text-body font-normal text-muted">{i.unit}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function ChainCalendar({ app, initialDate, compact }: { app: AppView; initialDate?: string | null; compact?: boolean }) {
  const [cursor, setCursor] = useState(startOfMonth(initialDate ?? app.today));
  const [selected, setSelected] = useState<string>(initialDate ?? app.today);
  const ui = useUI();
  const actions = useActions();
  const ws = app.state.profile.weekStart;

  useEffect(() => {
    if (initialDate) {
      setSelected(initialDate);
      setCursor(startOfMonth(initialDate));
    }
  }, [initialDate]);

  const first = startOfWeek(cursor, ws);
  const last = addDays(startOfWeek(endOfMonth(cursor), ws), 6);
  const evals = useMemo(() => evaluateRange(app.state, first, last, app.nowMs), [app.state, app.nowMs, first, last]);
  const byDate = new Map(evals.map((e) => [e.date, e]));
  const { month } = { month: parseDate(cursor).m };
  const year = parseDate(cursor).y;
  const order = [0, 1, 2, 3, 4, 5, 6].map((i) => (ws + i) % 7);
  const hasHistory = app.state.occurrences.length > 0;

  function go(delta: number) {
    const d = addDays(cursor, delta < 0 ? -1 : 32);
    const next = startOfMonth(d);
    setCursor(next);
    actions.ensureThrough(endOfMonth(next));
  }

  const sel = byDate.get(selected) ?? evaluateDate(app.state, selected, app.nowMs);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-card">
          {monthName(month)} {year}
        </h3>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => { setCursor(startOfMonth(app.today)); setSelected(app.today); }}>
            Today
          </Button>
          <IconButton label="Previous month" onClick={() => go(-1)}>
            <ChevronLeft className="h-5 w-5" />
          </IconButton>
          <IconButton label="Next month" onClick={() => go(1)}>
            <ChevronRight className="h-5 w-5" />
          </IconButton>
        </div>
      </div>

      <div role="grid" aria-label={`${monthName(month)} ${year} consistency calendar`}>
        <div role="row" className="mb-1 grid grid-cols-7 gap-1 text-center text-label text-muted">
          {order.map((d) => (
            <div key={d} role="columnheader">
              {weekdayName(d, true)}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {evals.map((e) => {
            const inMonth = e.date >= startOfMonth(cursor) && e.date <= endOfMonth(cursor);
            const m = restDayOn(app.state.profile.restDays, e.date) ? REST_META : STATUS_META[e.status];
            const isToday = e.date === app.today;
            const isSel = e.date === selected;
            return (
              <button
                key={e.date}
                role="gridcell"
                aria-selected={isSel}
                aria-label={`${formatLongDate(e.date)}: ${m.label}${e.requiredTotal ? `, ${e.completed} of ${e.requiredTotal} required done` : ""}`}
                onClick={() => setSelected(e.date)}
                className={cn(
                  "relative flex flex-col items-center justify-center rounded-2xl border text-body transition-all duration-150",
                  compact ? "h-10" : "h-12 sm:h-14",
                  m.cell,
                  !inMonth && "opacity-35",
                  isSel && "ring-2 ring-fg ring-offset-1 ring-offset-bg",
                )}
              >
                <span className={cn("tabular text-label font-medium", isToday && "rounded-full bg-accent px-1.5 text-accent-fg")}>{parseDate(e.date).d}</span>
                <span className="h-3.5">{m.icon}</span>
              </button>
            );
          })}
        </div>
      </div>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-label text-muted" aria-label="Legend">
        {(["green", "red", "pending", "neutral", "future"] as DayStatus[]).map((s) => (
          <li key={s} className="flex items-center gap-1.5">
            <span className={cn("flex h-5 w-5 items-center justify-center rounded-full border", STATUS_META[s].cell)}>{STATUS_META[s].icon}</span>
            {STATUS_META[s].label}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span className={cn("flex h-5 w-5 items-center justify-center rounded-full border", REST_META.cell)}>{REST_META.icon}</span>
          {REST_META.label}
        </li>
      </ul>

      {!hasHistory ? (
        <p className="rounded-xl bg-surface p-4 text-body text-muted">Your consistency calendar will begin as you complete your commitments.</p>
      ) : (
        <DayDetail app={app} e={sel} onOpen={(id) => ui.openActivity(id)} />
      )}
    </div>
  );
}

function DayDetail({ app, e, onOpen }: { app: AppView; e: DayEvaluation; onOpen: (id: string) => void }) {
  const m = restDayOn(app.state.profile.restDays, e.date) ? REST_META : STATUS_META[e.status];
  const snap = app.state.daily[e.date];
  const others = app.state.occurrences.filter((o) => o.date === e.date && (!o.required || o.state === "cancelled" || o.state === "rescheduled"));
  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-body font-semibold">{formatLongDate(e.date)}</h4>
        <Badge tone={m.tone} icon={m.icon}>
          {m.label}
        </Badge>
      </div>
      <RestBlock app={app} date={e.date} />
      <div>
        <p className="text-label font-medium uppercase tracking-wide text-muted">{e.status === "red" ? "Why this day is red" : "Result"}</p>
        <ul className="mt-1 space-y-1 text-body">
          {e.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </div>
      {e.items.length > 0 && (
        <ul className="divide-y divide-line">
          {e.items.map((i) => (
            <li key={i.occurrenceId}>
              <button onClick={() => onOpen(i.occurrenceId)} className="flex min-h-[44px] w-full items-center gap-3 py-2 text-left hover:opacity-80">
                <span className={cn("flex h-6 w-6 items-center justify-center rounded-full", i.outcome === "completed" || i.outcome === "corrected" ? "bg-success/15 text-success" : i.outcome === "missed" ? "bg-danger/15 text-danger" : "bg-warning/15 text-warning")}>
                  {i.outcome === "missed" ? <X className="h-3.5 w-3.5" strokeWidth={3} /> : i.outcome === "pending" ? <Clock className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-medium">{i.title}</span>
                  <span className="text-label text-muted tabular">
                    {app.fmtTime(i.startTime)}
                    {i.endTime && ` – ${app.fmtTime(i.endTime)}`}
                  </span>
                </span>
                <span className="text-label text-muted">{i.outcome === "corrected" ? "Completed (correction)" : i.outcome === "completed" ? "Completed" : i.outcome === "missed" ? "Missed" : "Open"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <p className="text-label text-muted">
          Not counted: {others.map((o) => `${o.title} (${o.state === "scheduled" ? "optional" : o.state})`).join(", ")}
        </p>
      )}
      {snap && (
        <p className="text-label text-muted">
          Recorded {app.fmtStamp(snap.evaluatedAt)} · revision {snap.revision}
          {snap.revision > 1 ? " (corrected, see history)" : ""}
        </p>
      )}
    </Card>
  );
}
