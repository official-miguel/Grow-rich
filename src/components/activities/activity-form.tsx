"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select, Switch, Textarea, Field } from "@/components/ui/form";
import { Overlay } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import { useUI } from "@/components/layout/ui-context";
import { useActions } from "@/hooks/use-actions";
import type { AppView } from "@/hooks/use-app";
import { addDays, addMinutesToTime, localTimeOf, weekdayName } from "@/lib/dates";
import { cn } from "@/lib/cn";
import type { EditScope } from "@/lib/services/activity-service";
import type { Priority, Recurrence } from "@/types";

type Preset = "none" | "daily" | "weekdays" | "weekly" | "monthly" | "custom";

function presetOf(r: Recurrence): Preset {
  if (r.freq === "none") return "none";
  if (r.freq === "daily" && r.interval === 1) return "daily";
  if (r.freq === "weekly" && r.interval === 1 && r.weekdays.join() === "1,2,3,4,5") return "weekdays";
  if (r.freq === "weekly" && r.interval === 1 && r.weekdays.length <= 1) return "weekly";
  if (r.freq === "monthly" && r.interval === 1) return "monthly";
  return "custom";
}

const REMINDERS = [
  { v: "", label: "No reminder" },
  { v: "0", label: "At start time" },
  { v: "5", label: "5 minutes before" },
  { v: "10", label: "10 minutes before" },
  { v: "15", label: "15 minutes before" },
  { v: "30", label: "30 minutes before" },
  { v: "60", label: "1 hour before" },
  { v: "1440", label: "1 day before" },
  { v: "custom", label: "Custom…" },
];

export function ActivityForm({ app }: { app: AppView }) {
  const { ui, close } = useUI();
  const form = ui.activityForm;
  const open = !!form;
  const actions = useActions();
  const toast = useToast();
  const editing = form?.mode === "edit" ? app.state.occurrences.find((o) => o.id === form.occurrenceId) : undefined;
  const series = editing ? app.state.series.find((s) => s.id === editing.seriesId) : undefined;
  const isRecurring = !!series && series.recurrence.freq !== "none";

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState(app.today);
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("10:00");
  const [location, setLocation] = useState("");
  const [priority, setPriority] = useState<Priority>("medium");
  const [required, setRequired] = useState(true);
  const [goalId, setGoalId] = useState("");
  const [preset, setPreset] = useState<Preset>("none");
  const [interval, setIntervalN] = useState(1);
  const [unit, setUnit] = useState<"daily" | "weekly" | "monthly">("weekly");
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [until, setUntil] = useState("");
  const [reminder, setReminder] = useState("");
  const [customReminder, setCustomReminder] = useState("20");
  const [scope, setScope] = useState<EditScope>("occurrence");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!form) return;
    setErrors({});
    setBusy(false);
    if (editing) {
      setTitle(editing.title);
      setDescription(editing.description);
      setDate(editing.date);
      setStart(editing.startTime);
      setEnd(editing.endTime ?? "");
      setLocation(editing.location);
      setPriority(editing.priority);
      setRequired(editing.required);
      setGoalId(editing.goalId ?? "");
      const r = series?.recurrence;
      if (r) {
        setPreset(presetOf(r));
        setIntervalN(r.interval);
        setUnit(r.freq === "none" ? "weekly" : r.freq);
        setWeekdays(r.weekdays);
        setUntil(r.until ?? "");
      }
      const rm = editing.reminderMinutes;
      if (rm == null) setReminder("");
      else if (REMINDERS.some((x) => x.v === String(rm))) setReminder(String(rm));
      else {
        setReminder("custom");
        setCustomReminder(String(rm));
      }
      setScope("occurrence");
    } else {
      const nowTime = localTimeOf(app.nowMs, app.tz);
      const d = form.date ?? app.today;
      const startT = d === app.today ? roundUp(nowTime) : "09:00";
      setTitle("");
      setDescription("");
      setDate(d);
      setStart(startT);
      setEnd(addMinutesToTime(startT, 60) > startT ? addMinutesToTime(startT, 60) : "");
      setLocation("");
      setPriority("medium");
      setRequired(true);
      setGoalId(form.goalId ?? "");
      setPreset("none");
      setIntervalN(1);
      setUnit("weekly");
      setWeekdays([]);
      setUntil("");
      setReminder(app.state.profile.reminders.enabled ? String(app.state.profile.reminders.defaultMinutes) : "");
      setScope("occurrence");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form]);

  const goals = useMemo(() => app.state.goals.filter((g) => g.status === "active" || g.id === goalId), [app.state.goals, goalId]);
  const locations = useMemo(() => Array.from(new Set(["Home", "Office", "School", ...app.state.series.map((s) => s.location).filter(Boolean)])), [app.state.series]);

  function buildRecurrence(): Recurrence {
    const u = until || null;
    switch (preset) {
      case "none":
        return { freq: "none", interval: 1, weekdays: [], until: null };
      case "daily":
        return { freq: "daily", interval: 1, weekdays: [], until: u };
      case "weekdays":
        return { freq: "weekly", interval: 1, weekdays: [1, 2, 3, 4, 5], until: u };
      case "weekly":
        return { freq: "weekly", interval: 1, weekdays: [], until: u };
      case "monthly":
        return { freq: "monthly", interval: 1, weekdays: [], until: u };
      default:
        return { freq: unit, interval: Math.max(1, interval || 1), weekdays: unit === "weekly" ? weekdays : [], until: u };
    }
  }

  function reminderValue(): number | null {
    if (reminder === "") return null;
    if (reminder === "custom") return Math.max(0, parseInt(customReminder, 10) || 0);
    return parseInt(reminder, 10);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const common = {
      title,
      description,
      startTime: start,
      endTime: end || null,
      location,
      priority,
      required,
      goalId: goalId || null,
      reminderMinutes: reminderValue(),
    };
    const r = editing
      ? actions.updateActivity(editing.id, scope, scope === "occurrence" ? common : { ...common, recurrence: buildRecurrence() })
      : actions.createActivity({ ...common, startDate: date, recurrence: buildRecurrence() });
    setBusy(false);
    if (!r.ok) {
      setErrors(r.error.fields ?? {});
      toast.error(r.error.message);
      return;
    }
    toast.success(editing ? "Activity updated" : "Activity added");
    close("activityForm");
  }

  const toggleDay = (d: number) => setWeekdays((w) => (w.includes(d) ? w.filter((x) => x !== d) : [...w, d].sort()));
  const showPattern = !editing || (isRecurring && scope !== "occurrence");

  return (
    <Overlay
      open={open}
      onClose={() => close("activityForm")}
      title={editing ? "Edit activity" : "New activity"}
      description={editing ? undefined : "Schedule something that matters today or in the future."}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={() => close("activityForm")}>
            Cancel
          </Button>
          <Button type="submit" form="activity-form" loading={busy}>
            {editing ? "Save changes" : "Add activity"}
          </Button>
        </>
      }
    >
      <form id="activity-form" onSubmit={submit} className="space-y-4" noValidate>
        {editing && isRecurring && (
          <fieldset className="rounded-xl bg-surface p-3">
            <legend className="px-1 text-label font-medium text-muted">Apply changes to</legend>
            <div className="flex flex-col gap-1 sm:flex-row sm:gap-4">
              {(
                [
                  ["occurrence", "Only this one"],
                  ["future", "This and future"],
                  ["series", "Entire series"],
                ] as const
              ).map(([v, l]) => (
                <label key={v} className="flex min-h-[32px] cursor-pointer items-center gap-2 text-body">
                  <input type="radio" name="scope" checked={scope === v} onChange={() => setScope(v)} className="accent-[rgb(var(--accent))]" />
                  {l}
                </label>
              ))}
            </div>
            <p className="px-1 pt-1 text-label text-muted">Finished and past occurrences are never changed.</p>
          </fieldset>
        )}
        <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} error={errors.title} placeholder="e.g. Deep work block" autoFocus data-autofocus maxLength={120} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Input label={editing ? "Date" : "Start date"} type="date" value={date} onChange={(e) => setDate(e.target.value)} disabled={!!editing} min={app.today} error={errors.startDate} hint={editing ? "Use Reschedule to move it" : undefined} />
          <Input label="Start time" type="time" value={start} onChange={(e) => setStart(e.target.value)} error={errors.startTime} />
          <Input label="End time" type="time" value={end} onChange={(e) => setEnd(e.target.value)} error={errors.endTime} hint={end ? undefined : "No end time: due by end of day"} />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Location" htmlFor="loc">
            <input id="loc" list="loc-list" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Home, Office, School, or anywhere" maxLength={120} className="h-10 w-full rounded-xl border border-line bg-bg px-3 text-body focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25" />
            <datalist id="loc-list">
              {locations.map((l) => (
                <option key={l} value={l} />
              ))}
            </datalist>
          </Field>
          <Select label="Priority" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </Select>
        </div>
        <Switch checked={required} onChange={setRequired} label="Required" description="A missed required activity turns the day red in your chain. Optional ones never do." />
        {showPattern && (
          <div className="space-y-3 rounded-xl border border-line p-3">
            <Select label="Repeat" value={preset} onChange={(e) => setPreset(e.target.value as Preset)}>
              <option value="none">Does not repeat</option>
              <option value="daily">Every day</option>
              <option value="weekdays">Weekdays (Mon–Fri)</option>
              <option value="weekly">Every week</option>
              <option value="monthly">Every month</option>
              <option value="custom">Custom…</option>
            </Select>
            {preset === "custom" && (
              <div className="space-y-3">
                <div className="flex items-end gap-2">
                  <Input label="Every" type="number" min={1} max={365} value={interval} onChange={(e) => setIntervalN(parseInt(e.target.value, 10) || 1)} wrapperClassName="w-24" error={errors["recurrence.interval"]} />
                  <Select label="Unit" value={unit} onChange={(e) => setUnit(e.target.value as typeof unit)} wrapperClassName="flex-1">
                    <option value="daily">day(s)</option>
                    <option value="weekly">week(s)</option>
                    <option value="monthly">month(s)</option>
                  </Select>
                </div>
                {unit === "weekly" && (
                  <div role="group" aria-label="Repeat on" className="flex flex-wrap gap-1.5">
                    {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                      <button key={d} type="button" aria-pressed={weekdays.includes(d)} onClick={() => toggleDay(d)} className={cn("h-9 min-w-[44px] rounded-lg border px-2 text-label font-medium", weekdays.includes(d) ? "border-accent bg-accent text-accent-fg" : "border-line text-muted hover:bg-surface")}>
                        {weekdayName(d, true)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {preset !== "none" && <Input label="Ends on (optional)" type="date" value={until} min={date} onChange={(e) => setUntil(e.target.value)} error={errors["recurrence.until"]} hint="Leave empty to repeat until you stop it" />}
          </div>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select label="Linked goal" value={goalId} onChange={(e) => setGoalId(e.target.value)} hint="Completing never changes goal progress by itself">
            <option value="">None</option>
            {goals.map((g) => (
              <option key={g.id} value={g.id}>
                {g.kind === "financial" ? "💰 " : "🎯 "}
                {g.title}
              </option>
            ))}
          </Select>
          <div>
            <Select label="Reminder" value={reminder} onChange={(e) => setReminder(e.target.value)}>
              {REMINDERS.map((r) => (
                <option key={r.v} value={r.v}>
                  {r.label}
                </option>
              ))}
            </Select>
            {reminder === "custom" && <Input label="Minutes before" type="number" min={0} value={customReminder} onChange={(e) => setCustomReminder(e.target.value)} wrapperClassName="mt-2" />}
          </div>
        </div>
        <Textarea label="Notes" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional details" maxLength={2000} />
        {date === addDays(app.today, 0) && !editing && <p className="text-label text-muted">Times are in {app.tz}.</p>}
      </form>
    </Overlay>
  );
}

function roundUp(t: string): string {
  const [h, m] = t.split(":").map(Number);
  const mins = Math.min(23 * 60 + 30, Math.ceil((h * 60 + m + 1) / 15) * 15);
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
}
