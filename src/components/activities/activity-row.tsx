"use client";

import { motion, useReducedMotion } from "framer-motion";
import { Check, CircleDot, MapPin, Repeat, X, Clock, CalendarClock, Ban, AlertTriangle } from "lucide-react";
import { rescheduleOptions } from "@/features/activities/reschedule-options";
import { displayStatus, STATUS_LABEL } from "@/features/activities/schedule";
import { useActions } from "@/hooks/use-actions";
import type { AppView } from "@/hooks/use-app";
import { completionOf } from "@/lib/services/activity-service";
import { cn } from "@/lib/cn";
import type { DisplayStatus, Occurrence } from "@/types";
import { IconButton } from "@/components/ui/button";
import { Badge, Menu, type Tone } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { useUI } from "@/components/layout/ui-context";

const statusTone: Record<DisplayStatus, Tone> = {
  upcoming: "neutral",
  in_progress: "accent",
  completed: "success",
  missed: "danger",
  rescheduled: "warning",
  cancelled: "neutral",
};
const statusIcon: Record<DisplayStatus, React.ReactNode> = {
  upcoming: <Clock className="h-3 w-3" />,
  in_progress: <CircleDot className="h-3 w-3" />,
  completed: <Check className="h-3 w-3" />,
  missed: <X className="h-3 w-3" />,
  rescheduled: <CalendarClock className="h-3 w-3" />,
  cancelled: <Ban className="h-3 w-3" />,
};

export function StatusBadge({ status, optional }: { status: DisplayStatus; optional?: boolean }) {
  return (
    <Badge tone={optional && status === "missed" ? "neutral" : statusTone[status]} icon={statusIcon[status]}>
      {STATUS_LABEL[status]}
    </Badge>
  );
}

export function useOccurrenceStatus(app: AppView, o: Occurrence): DisplayStatus {
  return displayStatus(o, !!completionOf(app.state, o.id), app.nowMs);
}

/** Shared completion handler: normal completion, or a prompt to record an audited correction when late. */
export function useCompleteHandler(app: AppView, method: "widget" | "manual") {
  const actions = useActions();
  const ui = useUI();
  const toast = useToast();
  return (o: Occurrence) => {
    const r = actions.completeActivity(o.id, { method });
    if (!r.ok) {
      if (r.error.code === "LATE") ui.openActivity(o.id);
      return;
    }
    if (r.duplicate) return;
    const goal = o.goalId ? app.state.goals.find((g) => g.id === o.goalId) : null;
    // Completing an activity NEVER changes goal progress by itself. We only offer to log it.
    if (goal && goal.status === "active") {
      if (goal.kind === "financial") toast.success(`Done: ${o.title}`, { label: "Record contribution", onClick: () => ui.openTx(goal.id, "contribution") });
      else if (goal.measurement !== "milestone") {
        const mins = o.endTime ? Math.max(1, (Number(o.endTime.slice(0, 2)) * 60 + Number(o.endTime.slice(3)) - (Number(o.startTime.slice(0, 2)) * 60 + Number(o.startTime.slice(3))))) : undefined;
        toast.success(`Done: ${o.title}`, { label: "Log progress", onClick: () => ui.openProgress(goal.id, o.id, goal.measurement === "duration" ? mins : 1) });
      } else toast.success(`Done: ${o.title}`);
    } else toast.success(`Done: ${o.title}`);
  };
}

/** One tap from any row: move it to a sensible slot, or pick your own date and time. */
export function RescheduleMenu({ app, o, onInk }: { app: AppView; o: Occurrence; /** For use on the ink hero card. */ onInk?: boolean }) {
  const actions = useActions();
  const toast = useToast();
  const ui = useUI();
  const items = rescheduleOptions(o, app.nowMs, app.tz).map((opt) => ({
    label: `${opt.label} · ${opt.detail}`,
    onSelect: () => {
      const r = actions.reschedule(o.id, opt.input);
      if (r.ok) toast.success(`Moved “${o.title}”: ${opt.label.toLowerCase()}, ${opt.detail}. The original stays in your history.`);
      else toast.error(r.error.message);
    },
  }));
  items.push({ label: "Pick date and time…", onSelect: () => ui.openActivity(o.id, "reschedule") });
  return (
    <Menu
      trigger={(p) => (
        <IconButton label={`Reschedule ${o.title}`} className={onInk ? "h-11 w-11 bg-white/10 text-white hover:bg-white/20 hover:text-white md:h-11 md:w-11" : undefined} {...p}>
          <CalendarClock className="h-4 w-4" aria-hidden />
        </IconButton>
      )}
      items={items}
    />
  );
}

export function ActivityRow({ app, o, compact, showDate, highlight, method = "manual" }: { app: AppView; o: Occurrence; compact?: boolean; showDate?: boolean; highlight?: boolean; method?: "widget" | "manual" }) {
  const ui = useUI();
  const status = useOccurrenceStatus(app, o);
  const complete = useCompleteHandler(app, method);
  const reduce = useReducedMotion();
  const done = status === "completed";
  const inactive = status === "cancelled" || status === "rescheduled";
  const canTick = status === "upcoming" || status === "in_progress";
  const missed = status === "missed";
  const goal = o.goalId ? app.state.goals.find((g) => g.id === o.goalId) : null;

  return (
    <div className={cn("group flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-surface", highlight && "bg-accent/8 ring-1 ring-accent/30", compact ? "min-h-[44px]" : "min-h-[56px]")}>
      <motion.button
        type="button"
        aria-label={done ? `${o.title}: completed. Open details` : missed ? `${o.title}: missed. Open details to record a correction` : inactive ? `${o.title}: ${STATUS_LABEL[status]}` : `Mark ${o.title} complete`}
        aria-pressed={done}
        disabled={inactive}
        onClick={() => (canTick ? complete(o) : ui.openActivity(o.id))}
        whileTap={reduce ? undefined : { scale: 0.88 }}
        className={cn(
          "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 transition-colors duration-200 md:h-6 md:w-6",
          done ? "border-success bg-success text-white" : missed ? (o.required ? "border-danger text-danger" : "border-line text-muted") : inactive ? "border-line text-muted opacity-60" : "border-muted/60 text-transparent hover:border-accent hover:text-accent-ink",
        )}
      >
        {done ? <Check className="h-4 w-4" strokeWidth={3} /> : missed ? <AlertTriangle className="h-3.5 w-3.5" /> : <Check className="h-4 w-4" strokeWidth={3} />}
      </motion.button>
      <button type="button" onClick={() => ui.openActivity(o.id)} className="min-w-0 flex-1 text-left">
        <div className="flex items-center gap-2">
          <span className={cn("truncate text-body font-medium", (done || inactive) && "text-muted", (status === "cancelled" || status === "rescheduled") && "line-through")}>{o.title}</span>
          {!o.required && <span className="shrink-0 text-label text-muted">optional</span>}
          {o.rescheduledFromId === null && o.sourceDate !== null && <Repeat className="hidden h-3 w-3 shrink-0 text-muted" aria-hidden />}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 text-label text-muted">
          <span className="tabular">
            {showDate && <>{app.fmtDate(o.date, { year: false })} · </>}
            {app.fmtTime(o.startTime)}
            {o.endTime && ` – ${app.fmtTime(o.endTime)}`}
          </span>
          {o.location && !compact && (
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3 w-3" aria-hidden />
              {o.location}
            </span>
          )}
          {goal && !compact && <span className="truncate">→ {goal.title}</span>}
        </div>
      </button>
      {!compact && (
        <span className={status === "upcoming" ? "hidden sm:inline-flex" : "inline-flex"}>
          <StatusBadge status={status} optional={!o.required} />
        </span>
      )}
      {!compact && canTick && <RescheduleMenu app={app} o={o} />}
      {compact && (missed || status === "in_progress") && <StatusBadge status={status} optional={!o.required} />}
    </div>
  );
}
