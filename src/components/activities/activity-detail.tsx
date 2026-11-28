"use client";

import { Ban, CalendarClock, Check, Flag, MapPin, Pencil, Repeat, RotateCcw, Target, Undo2, Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import { StatusBadge, useCompleteHandler, useOccurrenceStatus } from "./activity-row";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/form";
import { Badge } from "@/components/ui/misc";
import { Overlay } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import { useUI } from "@/components/layout/ui-context";
import { useActions } from "@/hooks/use-actions";
import type { AppView } from "@/hooks/use-app";
import { completionOf, type EditScope } from "@/lib/services/activity-service";
import { rescheduleOptions } from "@/features/activities/reschedule-options";
import { templateFromSeries } from "@/features/activities/quick-add";
import { addDays, formatLongDate, formatDate } from "@/lib/dates";
import type { ActivityInput } from "@/lib/validation/schemas";

type Mode = "view" | "reschedule" | "cancel" | "correct";

export function ActivityDetail({ app }: { app: AppView }) {
  const { ui, close, openActivityForm } = useUI();
  const o = ui.activityId ? app.state.occurrences.find((x) => x.id === ui.activityId) : undefined;
  return <Inner key={o?.id ?? "none"} app={app} id={ui.activityId} onClose={() => close("activityId")} onEdit={() => o && (close("activityId"), openActivityForm({ mode: "edit", occurrenceId: o.id }))} />;
}

function Inner({ app, id, onClose, onEdit }: { app: AppView; id: string | null; onClose: () => void; onEdit: () => void }) {
  const o = id ? app.state.occurrences.find((x) => x.id === id) : undefined;
  const actions = useActions();
  const toast = useToast();
  const ui = useUI();
  const [mode, setMode] = useState<Mode>("view");
  const [date, setDate] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [note, setNote] = useState("");
  const [scope, setScope] = useState<EditScope>("occurrence");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const complete = useCompleteHandler(app, "manual");
  const status = o ? useOccurrenceStatus(app, o) : "upcoming"; // eslint-disable-line react-hooks/rules-of-hooks

  useEffect(() => {
    if (o) {
      setDate(o.date);
      setStart(o.startTime);
      setEnd(o.endTime ?? "");
      setMode(ui.ui.activityMode === "reschedule" ? "reschedule" : "view");
      setNote("");
      setErrors({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!o) return <Overlay open={false} onClose={onClose} title="">{null}</Overlay>;
  const completion = completionOf(app.state, o.id);
  const series = app.state.series.find((s) => s.id === o.seriesId);
  const recurring = !!series && series.recurrence.freq !== "none";
  const goal = o.goalId ? app.state.goals.find((g) => g.id === o.goalId) : null;
  const open = status === "upcoming" || status === "in_progress";
  const history = app.state.auditLogs.filter((a) => a.entityId === o.id || a.detail?.newOccurrenceId === o.id).slice(-6).reverse();
  const movedTo = o.rescheduledToId ? app.state.occurrences.find((x) => x.id === o.rescheduledToId) : null;
  const movedFrom = o.rescheduledFromId ? app.state.occurrences.find((x) => x.id === o.rescheduledFromId) : null;

  function doReschedule(e: React.FormEvent) {
    e.preventDefault();
    const r = actions.reschedule(o!.id, { date, startTime: start, endTime: end || null, reason: note });
    if (!r.ok) {
      setErrors(r.error.fields ?? {});
      toast.error(r.error.message);
      return;
    }
    toast.success("Rescheduled. The original stays in your history.");
    onClose();
  }
  function doCancel() {
    const r = actions.cancel(o!.id, scope, note);
    if (r.ok) {
      toast.success(r.cancelled > 1 ? `${r.cancelled} activities cancelled` : "Activity cancelled");
      onClose();
    }
  }
  /** Same activity again tomorrow, one tap: reuses its time, length, priority, place and reminder. */
  function doAgain() {
    if (!series) return;
    const r = actions.createActivity({ ...templateFromSeries(series), startDate: addDays(app.today, 1), recurrence: { freq: "none", interval: 1, weekdays: [], until: null } } as ActivityInput);
    if (!r.ok) {
      toast.error(r.error.message);
      return;
    }
    toast.success(`Added “${o!.title}” for tomorrow at ${app.fmtTime(series.startTime)}`);
    onClose();
  }
  function doCorrection() {
    const r = actions.completeActivity(o!.id, { asCorrection: true, note });
    if (!r.ok) {
      setErrors(r.error.fields ?? {});
      return;
    }
    toast.success("Correction recorded and logged in history");
    setMode("view");
  }

  return (
    <Overlay
      open
      onClose={onClose}
      title={o.title}
      description={`${formatLongDate(o.date)} · ${app.fmtTime(o.startTime)}${o.endTime ? ` – ${app.fmtTime(o.endTime)}` : ""}`}
      footer={
        mode === "view" ? (
          <>
            {open && (
              <>
                <Button variant="ghost" icon={<Ban className="h-4 w-4" />} onClick={() => setMode("cancel")}>
                  Cancel
                </Button>
                <Button variant="secondary" icon={<CalendarClock className="h-4 w-4" />} onClick={() => setMode("reschedule")}>
                  Reschedule
                </Button>
                <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={onEdit}>
                  Edit
                </Button>
                <Button icon={<Check className="h-4 w-4" />} onClick={() => complete(o)}>
                  Complete
                </Button>
              </>
            )}
            {status === "missed" && !completion && (
              <Button variant="secondary" onClick={() => setMode("correct")}>
                Record a correction
              </Button>
            )}
            {!open && !recurring && series && (
              <Button variant="secondary" icon={<RotateCcw className="h-4 w-4" />} onClick={doAgain}>
                Do again tomorrow
              </Button>
            )}
            {completion && (
              <Button variant="ghost" icon={<Undo2 className="h-4 w-4" />} onClick={() => actions.undoCompletion(o.id)}>
                Undo
              </Button>
            )}
          </>
        ) : mode === "reschedule" ? (
          <>
            <Button variant="ghost" onClick={() => setMode("view")}>
              Back
            </Button>
            <Button type="submit" form="resched">
              Reschedule
            </Button>
          </>
        ) : mode === "cancel" ? (
          <>
            <Button variant="ghost" onClick={() => setMode("view")}>
              Keep it
            </Button>
            <Button variant="danger" onClick={doCancel}>
              Cancel activity
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={() => setMode("view")}>
              Back
            </Button>
            <Button onClick={doCorrection}>Record correction</Button>
          </>
        )
      }
    >
      {mode === "view" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={status} />
            <Badge tone={o.required ? "accent" : "neutral"} icon={<Flag className="h-3 w-3" />}>
              {o.required ? "Required" : "Optional"}
            </Badge>
            <Badge>{o.priority}</Badge>
            {recurring && (
              <Badge icon={<Repeat className="h-3 w-3" />}>Repeats</Badge>
            )}
          </div>
          {o.description && <p className="whitespace-pre-wrap text-body">{o.description}</p>}
          <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-2 text-body">
            {o.location && (
              <>
                <dt className="flex items-center gap-1 text-muted"><MapPin className="h-4 w-4" aria-hidden /> Where</dt>
                <dd>{o.location}</dd>
              </>
            )}
            {goal && (
              <>
                <dt className="flex items-center gap-1 text-muted">{goal.kind === "financial" ? <Wallet className="h-4 w-4" aria-hidden /> : <Target className="h-4 w-4" aria-hidden />} Goal</dt>
                <dd>
                  <button className="text-accent-ink hover:underline" onClick={() => { onClose(); goal.kind === "financial" ? ui.openFinancialGoal(goal.id) : ui.openPersonalGoal(goal.id); }}>
                    {goal.title}
                  </button>
                </dd>
              </>
            )}
            {o.reminderMinutes != null && (
              <>
                <dt className="text-muted">Reminder</dt>
                <dd>{o.reminderMinutes === 0 ? "At start" : `${o.reminderMinutes} min before`}</dd>
              </>
            )}
            {completion && (
              <>
                <dt className="text-muted">Completed</dt>
                <dd>
                  {app.fmtStamp(completion.completedAt)} <span className="text-muted">({completion.method}{completion.isCorrection ? ", correction" : ""})</span>
                  {completion.note && <div className="text-muted">“{completion.note}”</div>}
                </dd>
              </>
            )}
            {movedTo && (
              <>
                <dt className="text-muted">Moved to</dt>
                <dd><button className="text-accent-ink hover:underline" onClick={() => ui.openActivity(movedTo.id)}>{formatDate(movedTo.date, app.state.profile.dateFormat)} {app.fmtTime(movedTo.startTime)}</button></dd>
              </>
            )}
            {movedFrom && (
              <>
                <dt className="text-muted">Moved from</dt>
                <dd>{formatDate(movedFrom.date, app.state.profile.dateFormat)} {app.fmtTime(movedFrom.startTime)}</dd>
              </>
            )}
            {o.cancelledAt && (
              <>
                <dt className="text-muted">Cancelled</dt>
                <dd>{app.fmtStamp(o.cancelledAt)}{o.cancelReason && ` — ${o.cancelReason}`}</dd>
              </>
            )}
          </dl>
          {status === "missed" && o.required && !completion && (
            <p className="rounded-xl bg-danger/10 p-3 text-body text-danger">This required activity wasn&apos;t completed by its deadline, so this day is red. If you did do it, you can record a correction; it stays visible in your history.</p>
          )}
          {status === "missed" && !o.required && !completion && (
            <p className="rounded-xl bg-surface p-3 text-body text-muted">This optional activity is past its deadline, so it can no longer be moved. Past activities stay in your history. Use &ldquo;Do again tomorrow&rdquo; to plan it again.</p>
          )}
          {history.length > 0 && (
            <details className="text-label text-muted">
              <summary className="cursor-pointer font-medium">History</summary>
              <ul className="mt-1 space-y-0.5">
                {history.map((h) => (
                  <li key={h.id}>
                    {app.fmtStamp(h.at)} · {h.action.replace(/\./g, " ")}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      {mode === "reschedule" && (
        <form id="resched" onSubmit={doReschedule} className="space-y-4" noValidate>
          <div role="group" aria-label="Quick picks" className="flex flex-wrap gap-1.5">
            {rescheduleOptions(o, app.nowMs, app.tz).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => (setDate(opt.input.date), setStart(opt.input.startTime), setEnd(opt.input.endTime ?? ""), setErrors({}))}
                className="rounded-full border border-line bg-bg px-3 py-1.5 text-label text-fg transition-colors hover:border-accent"
              >
                {opt.label} <span className="text-muted">{opt.detail}</span>
              </button>
            ))}
          </div>
          <p className="text-body text-muted">The original stays in your history marked as rescheduled; the new time becomes the commitment.</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Input label="Date" type="date" min={app.today} value={date} onChange={(e) => setDate(e.target.value)} error={errors.date} />
            <Input label="Start" type="time" value={start} onChange={(e) => setStart(e.target.value)} error={errors.startTime} />
            <Input label="End" type="time" value={end} onChange={(e) => setEnd(e.target.value)} error={errors.endTime} />
          </div>
          <Textarea label="Reason (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        </form>
      )}
      {mode === "cancel" && (
        <div className="space-y-4">
          {recurring && (
            <fieldset className="rounded-xl bg-surface p-3">
              <legend className="px-1 text-label font-medium text-muted">Cancel</legend>
              {(
                [
                  ["occurrence", "Only this one"],
                  ["future", "This and future"],
                  ["series", "Entire series (upcoming)"],
                ] as const
              ).map(([v, l]) => (
                <label key={v} className="flex min-h-[32px] cursor-pointer items-center gap-2 text-body">
                  <input type="radio" name="cscope" checked={scope === v} onChange={() => setScope(v)} className="accent-[rgb(var(--accent))]" />
                  {l}
                </label>
              ))}
            </fieldset>
          )}
          <Textarea label="Reason (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <p className="text-label text-muted">Cancellations are recorded in your history and are excluded from your chain. Past activities can&apos;t be cancelled.</p>
        </div>
      )}
      {mode === "correct" && (
        <div className="space-y-4">
          <p className="text-body text-muted">Record that you completed this on time but didn&apos;t tick it. This is logged as a correction and shown on that day in your chain.</p>
          <Textarea label="What happened?" value={note} onChange={(e) => setNote(e.target.value)} error={errors.note} placeholder="e.g. Finished at 8:45 but forgot to mark it" />
        </div>
      )}
    </Overlay>
  );
}
