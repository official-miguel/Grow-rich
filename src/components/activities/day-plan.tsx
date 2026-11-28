"use client";

import { AlertTriangle, Check } from "lucide-react";
import { RescheduleMenu, useCompleteHandler, useOccurrenceStatus } from "@/components/activities/activity-row";
import { useUI } from "@/components/layout/ui-context";
import { Card } from "@/components/ui/misc";
import { deadlineMs } from "@/features/activities/schedule";
import type { AppView } from "@/hooks/use-app";
import { cn } from "@/lib/cn";
import type { Occurrence } from "@/types";

/**
 * A day as numbered steps on a timeline, with a dark "Day progress / Complete next" bar underneath.
 * Used on the home screen and the Activities page. `footer` is for today only (you cannot tick off tomorrow).
 */
export function DayPlan({ app, items, footer = true }: { app: AppView; items: Occurrence[]; footer?: boolean }) {
  const complete = useCompleteHandler(app, "manual");
  const doneIds = new Set(app.state.completions.map((c) => c.occurrenceId));
  const steps = [...items].sort((a, b) => a.startTime.localeCompare(b.startTime) || a.title.localeCompare(b.title));
  const counted = steps.filter((o) => o.state !== "cancelled" && o.state !== "rescheduled");
  const done = counted.filter((o) => doneIds.has(o.id)).length;
  const nextOpen = steps.find((o) => o.state === "scheduled" && !doneIds.has(o.id) && app.nowMs <= deadlineMs(o));
  return (
    <Card>
      <ol className="p-4 sm:p-5">
        {steps.map((o, i) => (
          <PlanStep key={o.id} app={app} o={o} index={i + 1} last={i === steps.length - 1} highlight={footer && nextOpen?.id === o.id} />
        ))}
      </ol>
      {footer && (
        <div className="ink-card flex items-center justify-between gap-3 rounded-b-2xl px-5 py-4">
          <span className="ink-fx" aria-hidden />
          <div className="relative z-10">
            <p className="text-label text-white/60">Day progress</p>
            <p className="text-[28px] font-bold leading-8 tabular">
              {done}
              <span className="text-[18px] font-semibold text-white/50"> of {counted.length}</span>
            </p>
          </div>
          {nextOpen ? (
            <button type="button" onClick={() => complete(nextOpen)} className="relative z-10 inline-flex h-11 items-center gap-2 rounded-full bg-accent px-5 text-body font-semibold text-accent-fg transition-transform active:scale-[0.98]">
              <Check className="h-4 w-4" strokeWidth={3} aria-hidden /> Complete next
            </button>
          ) : (
            <span className="relative z-10 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-2 text-label font-semibold">
              <Check className="h-4 w-4 text-accent" strokeWidth={3} aria-hidden /> {done === counted.length ? "All done" : "Nothing open"}
            </span>
          )}
        </div>
      )}
    </Card>
  );
}

export function PlanStep({ app, o, index, last, highlight }: { app: AppView; o: Occurrence; index: number; last: boolean; highlight: boolean }) {
  const ui = useUI();
  const status = useOccurrenceStatus(app, o);
  const complete = useCompleteHandler(app, "manual");
  const done = status === "completed";
  const missed = status === "missed";
  const inactive = status === "cancelled" || status === "rescheduled";
  const canTick = status === "upcoming" || status === "in_progress";
  return (
    <li className={cn("relative flex gap-3", !last && "pb-5")}>
      <div className="flex flex-col items-center">
        <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold tabular", highlight ? "border-accent bg-accent text-accent-fg" : "border-line bg-bg text-muted")}>{index}</span>
        {!last && <span className="mt-1 w-px flex-1 bg-line" aria-hidden />}
      </div>
      <button type="button" onClick={() => ui.openActivity(o.id)} className="min-w-0 flex-1 text-left">
        <p className={cn("eyebrow text-[10px]", o.required ? "text-accent-ink" : "text-muted")}>{o.required ? "Required" : "Optional"}</p>
        <p className={cn("truncate text-body font-semibold", (done || inactive) && "text-muted", inactive && "line-through")}>{o.title}</p>
        <p className="text-label text-muted tabular">
          {o.date !== app.today && `${app.fmtDate(o.date, { year: false })} · `}
          {app.fmtTime(o.startTime)}
          {o.endTime && ` – ${app.fmtTime(o.endTime)}`}
          {o.location && ` · ${o.location}`}
          {inactive && ` · ${status}`}
          {missed && " · missed"}
        </p>
      </button>
      {canTick && <RescheduleMenu app={app} o={o} />}
      <button
        type="button"
        aria-label={done ? `${o.title}: completed. Open details` : missed ? `${o.title}: missed. Open details` : inactive ? `${o.title}: ${status}` : `Mark ${o.title} complete`}
        aria-pressed={done}
        disabled={inactive}
        onClick={() => (canTick ? complete(o) : ui.openActivity(o.id))}
        className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 transition-colors active:scale-95 md:h-9 md:w-9",
          done ? "border-[#0A0A0A] bg-[#0A0A0A] text-accent" : missed ? (o.required ? "border-danger text-danger" : "border-line text-muted") : inactive ? "border-line text-transparent opacity-50" : "border-line text-transparent hover:border-accent hover:text-accent-ink",
        )}
      >
        {missed ? <AlertTriangle className="h-4 w-4" aria-hidden /> : <Check className="h-5 w-5" strokeWidth={3} aria-hidden />}
      </button>
    </li>
  );
}
