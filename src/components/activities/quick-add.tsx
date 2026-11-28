"use client";

import { CornerDownLeft, History, Mic, Square, Zap } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import { normalizeSpeech } from "@/features/activities/speech";
import { parseRestDay } from "@/features/rest-days/parse";
import { REST_LABEL } from "@/features/rest-days/rest";
import { useSpeech } from "@/hooks/use-speech";
import { Badge } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { parseQuickAdd, suggestTemplates, templateFromSeries } from "@/features/activities/quick-add";
import { useActions } from "@/hooks/use-actions";
import type { AppView } from "@/hooks/use-app";
import { addDays, localTimeOf, weekdayName } from "@/lib/dates";
import { cn } from "@/lib/cn";
import type { ActivityInput } from "@/lib/validation/schemas";
import type { Recurrence } from "@/types";

function repeatLabel(r: Recurrence): string | null {
  if (r.freq === "none") return null;
  if (r.freq === "daily") return r.interval === 1 ? "Every day" : `Every ${r.interval} days`;
  if (r.freq === "monthly") return r.interval === 1 ? "Every month" : `Every ${r.interval} months`;
  if (r.weekdays.join() === "1,2,3,4,5") return "Weekdays";
  return r.weekdays.length ? `Every ${r.weekdays.map((d) => weekdayName(d, true)).join(" ")}` : "Every week";
}

/**
 * One line adds an activity: "Gym 6-7pm every mon wed fri !high". What was understood is shown as chips before anything
 * is created, and starting to type a title offers earlier activities to repeat in one step.
 */
export function QuickAdd({ app, className, autoFocus, onAdded }: { app: AppView; className?: string; autoFocus?: boolean; onAdded?: () => void }) {
  const actions = useActions();
  const toast = useToast();
  const [text, setText] = useState("");
  const [base, setBase] = useState<Partial<ActivityInput> | null>(null);
  const [error, setError] = useState("");
  const helpId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [heard, setHeard] = useState(false);
  const prof = app.state.profile;

  // Voice: the transcript fills the same box, so you see (and can fix) exactly what will be added before you confirm.
  const speech = useSpeech((t, interim) => {
    setText(normalizeSpeech(t));
    setBase(null);
    setError("");
    if (!interim) {
      setHeard(true);
      inputRef.current?.focus();
    }
  });

  const result = useMemo(
    () => parseQuickAdd(text, { today: app.today, nowTime: localTimeOf(app.nowMs, app.tz), defaultReminder: prof.reminders.enabled ? prof.reminders.defaultMinutes : null }, base ?? {}),
    [text, base, app.today, app.nowMs, app.tz, prof.reminders.enabled, prof.reminders.defaultMinutes],
  );
  const suggestions = useMemo(() => (base ? [] : suggestTemplates(app.state.series, text)), [app.state.series, text, base]);
  const input = result.input;
  // "rest day tomorrow" / "sick day" declares a rest day instead of adding an activity.
  const restPhrase = useMemo(() => (base ? null : parseRestDay(text, { today: app.today, nowTime: localTimeOf(app.nowMs, app.tz), defaultReminder: null })), [text, base, app.today, app.nowMs, app.tz]);

  const dateLabel = (d: string) => (d === app.today ? "Today" : d === addDays(app.today, 1) ? "Tomorrow" : app.fmtDate(d, { weekday: true, year: false }));
  const chips: Array<{ label: string; tone: "accent" | "neutral" | "warning" }> = [];
  if (input) {
    chips.push({ label: dateLabel(input.startDate), tone: result.said.date ? "accent" : "neutral" });
    chips.push({ label: input.endTime ? `${app.fmtTime(input.startTime)} – ${app.fmtTime(input.endTime)}` : app.fmtTime(input.startTime), tone: result.said.time || base ? "accent" : "neutral" });
    const rep = repeatLabel(input.recurrence);
    if (rep) chips.push({ label: rep, tone: "accent" });
    chips.push({ label: input.required ? "Required" : "Optional", tone: input.required ? "neutral" : "warning" });
    if (input.priority !== "medium") chips.push({ label: input.priority[0].toUpperCase() + input.priority.slice(1), tone: "accent" });
    if (input.reminderMinutes != null && result.said.reminder) chips.push({ label: input.reminderMinutes === 0 ? "Remind at start" : `Remind ${input.reminderMinutes}m before`, tone: "accent" });
    if (input.location) chips.push({ label: `@ ${input.location}`, tone: "accent" });
  }

  function reset() {
    speech.stop();
    setText("");
    setBase(null);
    setError("");
    setHeard(false);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (restPhrase) {
      const rr = actions.declareRestDay({ date: restPhrase.date, reason: restPhrase.reason });
      if (!rr.ok) {
        setError(rr.error.message);
        toast.error(rr.error.message);
        return;
      }
      toast.success(`${dateLabel(restPhrase.date)} is a rest day. Your chain is safe.`);
      reset();
      onAdded?.();
      return;
    }
    if (!input) return;
    const r = actions.createActivity(input);
    if (!r.ok) {
      setError(r.error.fields ? Object.values(r.error.fields)[0] ?? r.error.message : r.error.message);
      toast.error(r.error.message);
      return;
    }
    toast.success(`Added “${input.title}” · ${dateLabel(input.startDate)} ${app.fmtTime(input.startTime)}`);
    reset();
    onAdded?.();
  }

  return (
    <form onSubmit={submit} className={cn("space-y-2", className)} aria-label="Quick add activity">
      <div className="relative">
        <Zap className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-accent-ink" aria-hidden />
        <input
          ref={inputRef}
          value={text}
          autoFocus={autoFocus}
          data-autofocus
          onChange={(e) => {
            setText(e.target.value);
            setError("");
            setHeard(false);
            if (base && !e.target.value.trim()) setBase(null);
          }}
          onKeyDown={(e) => e.key === "Escape" && reset()}
          aria-label="Quick add"
          aria-describedby={helpId}
          placeholder="Quick add: Gym 6-7pm every mon wed fri !high"
          maxLength={200}
          className={cn(
            "h-12 w-full rounded-full border border-line bg-bg pl-10 text-body text-fg shadow-card placeholder:text-muted/80 transition-colors hover:border-muted/60 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25",
            speech.supported ? "pr-24" : "pr-12",
          )}
        />
        <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
          {speech.supported && (
            <button
              type="button"
              onClick={speech.listening ? speech.stop : speech.start}
              aria-pressed={speech.listening}
              aria-label={speech.listening ? "Stop listening" : "Speak your activity"}
              title={speech.listening ? "Stop listening" : "Speak your activity"}
              className={cn(
                "flex h-9 w-9 items-center justify-center rounded-full transition-colors",
                speech.listening ? "animate-pulse bg-accent text-accent-fg motion-reduce:animate-none" : "text-muted hover:bg-surface hover:text-fg",
              )}
            >
              {speech.listening ? <Square className="h-4 w-4 fill-current" aria-hidden /> : <Mic className="h-[18px] w-[18px]" aria-hidden />}
            </button>
          )}
          <button type="submit" disabled={!input && !restPhrase} aria-label="Add activity" className="flex h-9 w-9 items-center justify-center rounded-full bg-fg text-bg transition-opacity enabled:hover:opacity-85 disabled:bg-surface disabled:text-muted disabled:opacity-60">
            <CornerDownLeft className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>
      {speech.listening && (
        <p role="status" className="text-label text-muted">
          Listening… take your time, like &ldquo;Gym tomorrow at six pm every Monday&rdquo;. I&apos;ll wait through pauses and stop after a few quiet seconds, or tap the square. Your browser&apos;s speech service turns your voice into text.
        </p>
      )}
      {heard && !speech.listening && input && <p className="text-label text-muted">Heard you. Check it below, then press Enter or the arrow to add.</p>}
      {speech.error && (
        <p role="alert" className="text-label text-danger">
          {speech.error}
        </p>
      )}

      {suggestions.length > 0 && (
        <ul aria-label="Repeat an earlier activity" className="flex flex-wrap gap-1.5">
          {suggestions.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => {
                  setBase(templateFromSeries(s));
                  setText(s.title);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-label text-fg transition-colors hover:border-accent hover:text-accent-ink"
              >
                <History className="h-3 w-3" aria-hidden />
                {s.title}
                <span className="text-muted">
                  {app.fmtTime(s.startTime)}
                  {repeatLabel(s.recurrence) ? ` · ${repeatLabel(s.recurrence)}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {restPhrase ? (
        <div className="flex flex-wrap items-center gap-1.5" aria-live="polite">
          <Badge tone="accent">Rest day</Badge>
          <Badge tone="accent">{dateLabel(restPhrase.date)}</Badge>
          <Badge>{REST_LABEL[restPhrase.reason]}</Badge>
          <span className="text-label text-muted">Press Enter to declare it. Required activities that day don&apos;t count.</span>
        </div>
      ) : input ? (
        <div className="flex flex-wrap items-center gap-1.5" aria-live="polite">
          {chips.map((c, i) => (
            <Badge key={i} tone={c.tone}>
              {c.label}
            </Badge>
          ))}
          {!input.endTime && <span className="text-label text-muted">No end time: due by midnight. Add “for 1h” to set one.</span>}
        </div>
      ) : (
        <p id={helpId} className="text-label text-muted">
          {text.trim() ? "Add a title to go with that." : "Try “Call bank tomorrow 10am”, “Run 6am for 45m daily” or “Report fri !critical”. Press Enter to add."}
        </p>
      )}
      {error && (
        <p role="alert" className="text-label text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
