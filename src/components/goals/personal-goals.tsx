"use client";

import { Archive, Check, Pause, Pencil, Play, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/form";
import { Badge, ProgressBar } from "@/components/ui/misc";
import { Overlay } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import { useUI } from "@/components/layout/ui-context";
import { useActions } from "@/hooks/use-actions";
import type { AppView } from "@/hooks/use-app";
import { personalProgress } from "@/features/personal-goals/progress";
import { cn } from "@/lib/cn";
import type { MeasurementType, Priority } from "@/types";
import { PriorityBadge } from "./goal-bits";

const MEASURES: { v: MeasurementType; label: string; hint: string }[] = [
  { v: "milestone", label: "Milestones", hint: "Progress = milestones you complete (e.g. course modules)" },
  { v: "quantity", label: "Quantity", hint: "Progress = amounts you log (e.g. books read)" },
  { v: "duration", label: "Duration", hint: "Progress = minutes you confirm (e.g. study time)" },
  { v: "completion", label: "Done / not done", hint: "Progress = you mark it finished" },
];

export function PersonalGoalForm({ app }: { app: AppView }) {
  const { ui, close } = useUI();
  const f = ui.personalForm;
  const goal = f?.goalId ? app.state.goals.find((g) => g.id === f.goalId) : undefined;
  const actions = useActions();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("General");
  const [priority, setPriority] = useState<Priority>("medium");
  const [deadline, setDeadline] = useState("");
  const [measurement, setMeasurement] = useState<MeasurementType>("milestone");
  const [target, setTarget] = useState("");
  const [unit, setUnit] = useState("");
  const [milestones, setMilestones] = useState<string[]>([""]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!f) return;
    setErrors({});
    if (goal) {
      setTitle(goal.title);
      setDescription(goal.description);
      setCategory(goal.category);
      setPriority(goal.priority);
      setDeadline(goal.deadline ?? "");
      setMeasurement(goal.measurement!);
      setTarget(goal.measurement === "duration" ? String(goal.targetValue ?? "") : String(goal.targetValue ?? ""));
      setUnit(goal.unit ?? "");
    } else {
      setTitle("");
      setDescription("");
      setCategory("General");
      setPriority("medium");
      setDeadline("");
      setMeasurement("milestone");
      setTarget("");
      setUnit("");
      setMilestones([""]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const base = {
      title,
      description,
      category,
      priority,
      deadline: deadline || null,
      icon: goal?.icon ?? "target",
      targetValue: target ? parseInt(target, 10) : undefined,
      unit: unit || undefined,
    };
    const r = goal
      ? actions.updatePersonalGoal(goal.id, base)
      : actions.createPersonalGoal({ ...base, measurement, milestones: milestones.map((m) => m.trim()).filter(Boolean) });
    if (!r.ok) {
      setErrors(r.error.fields ?? {});
      toast.error(r.error.message);
      return;
    }
    toast.success(goal ? "Goal updated" : "Goal created");
    close("personalForm");
  }

  return (
    <Overlay
      open={!!f}
      onClose={() => close("personalForm")}
      title={goal ? "Edit goal" : "New personal goal"}
      description="Something meaningful you're working towards."
      footer={
        <>
          <Button variant="ghost" onClick={() => close("personalForm")}>
            Cancel
          </Button>
          <Button type="submit" form="pg-form">
            {goal ? "Save" : "Create goal"}
          </Button>
        </>
      }
    >
      <form id="pg-form" onSubmit={submit} className="space-y-4" noValidate>
        <Input label="Goal" value={title} onChange={(e) => setTitle(e.target.value)} error={errors.title} placeholder="e.g. Read 20 books" data-autofocus />
        {!goal && (
          <Select label="How will you measure it?" value={measurement} onChange={(e) => setMeasurement(e.target.value as MeasurementType)} hint={MEASURES.find((m) => m.v === measurement)?.hint}>
            {MEASURES.map((m) => (
              <option key={m.v} value={m.v}>
                {m.label}
              </option>
            ))}
          </Select>
        )}
        {(measurement === "quantity" || measurement === "duration") && (
          <div className="grid grid-cols-2 gap-3">
            <Input label={measurement === "duration" ? "Target (minutes)" : "Target amount"} type="number" min={1} value={target} onChange={(e) => setTarget(e.target.value)} error={errors.targetValue} hint={measurement === "duration" ? "60 = 1 hour" : undefined} />
            {measurement === "quantity" && <Input label="Unit" value={unit} onChange={(e) => setUnit(e.target.value)} error={errors.unit} placeholder="books, pages…" />}
          </div>
        )}
        {measurement === "milestone" && !goal && (
          <div className="space-y-2">
            <p className="text-label font-medium text-muted">Milestones</p>
            {milestones.map((m, i) => (
              <div key={i} className="flex gap-2">
                <input aria-label={`Milestone ${i + 1}`} value={m} onChange={(e) => setMilestones((l) => l.map((x, j) => (j === i ? e.target.value : x)))} placeholder={`Milestone ${i + 1}`} className="h-10 w-full rounded-xl border border-line bg-bg px-3 text-body focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25" />
                {milestones.length > 1 && (
                  <IconButton label="Remove milestone" onClick={() => setMilestones((l) => l.filter((_, j) => j !== i))}>
                    <Trash2 className="h-4 w-4" />
                  </IconButton>
                )}
              </div>
            ))}
            {errors.milestones && <p role="alert" className="text-label text-danger">{errors.milestones}</p>}
            <Button size="sm" variant="ghost" icon={<Plus className="h-4 w-4" />} onClick={() => setMilestones((l) => [...l, ""])}>
              Add milestone
            </Button>
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Select label="Priority" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </Select>
          <Input label="Category" value={category} onChange={(e) => setCategory(e.target.value)} />
          <Input label="Deadline" type="date" value={deadline} min={app.today} onChange={(e) => setDeadline(e.target.value)} />
        </div>
        <Textarea label="Description" value={description} onChange={(e) => setDescription(e.target.value)} />
      </form>
    </Overlay>
  );
}

export function ProgressForm({ app }: { app: AppView }) {
  const { ui, close } = useUI();
  const f = ui.progressForm;
  const goal = f ? app.state.goals.find((g) => g.id === f.goalId) : undefined;
  const actions = useActions();
  const toast = useToast();
  const [amount, setAmount] = useState("1");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [key, setKey] = useState("");
  useEffect(() => {
    if (f) {
      setAmount(String(f.suggested ?? 1));
      setNote("");
      setError("");
      setKey(crypto.randomUUID());
    }
  }, [f]);
  if (!goal) return <Overlay open={false} onClose={() => {}} title="">{null}</Overlay>;
  const isDur = goal.measurement === "duration";

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = parseInt(amount, 10);
    const r = actions.logProgress(goal!.id, { delta: n, note, occurrenceId: f?.occurrenceId ?? null, idempotencyKey: key });
    if (!r.ok) {
      setError(r.error.fields?.delta ?? r.error.message);
      return;
    }
    toast.success(r.duplicate ? "Already logged" : "Progress logged");
    close("progressForm");
  }

  return (
    <Overlay
      open={!!f}
      onClose={() => close("progressForm")}
      title="Log progress"
      description={goal.title}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={() => close("progressForm")}>
            Cancel
          </Button>
          <Button type="submit" form="prog-form">
            Log it
          </Button>
        </>
      }
    >
      <form id="prog-form" onSubmit={submit} className="space-y-4" noValidate>
        {goal.measurement === "completion" ? (
          <p className="text-body">Mark “{goal.title}” as done?</p>
        ) : (
          <Input label={isDur ? "Minutes you actually did" : `How many ${goal.unit ?? ""}?`} type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} error={error} data-autofocus hint={f?.occurrenceId ? "Confirm the amount: finishing an activity doesn't log progress on its own." : undefined} />
        )}
        <Input label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
      </form>
    </Overlay>
  );
}

export function PersonalGoalDetail({ app }: { app: AppView }) {
  const { ui, close, openPersonalForm, openProgress } = useUI();
  const id = ui.personalGoalId;
  const goal = id ? app.state.goals.find((g) => g.id === id) : undefined;
  const actions = useActions();
  const [ms, setMs] = useState("");
  if (!goal) return <Overlay open={false} onClose={() => {}} title="">{null}</Overlay>;
  const p = personalProgress(goal, app.state.progress);
  const entries = app.state.progress.filter((e) => e.goalId === goal.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const reversed = new Set(entries.filter((e) => e.reversesId).map((e) => e.reversesId));
  const logs = goal.measurement === "quantity" || goal.measurement === "duration" || goal.measurement === "completion";

  return (
    <Overlay
      open={!!id}
      onClose={() => close("personalGoalId")}
      variant="drawer"
      title={goal.title}
      description={goal.description || goal.category}
      headerExtra={
        <IconButton label="Edit goal" onClick={() => (close("personalGoalId"), openPersonalForm(goal.id))}>
          <Pencil className="h-4 w-4" />
        </IconButton>
      }
      footer={
        <>
          {goal.status === "archived" || goal.status === "paused" ? (
            <Button variant="secondary" icon={<Play className="h-4 w-4" />} onClick={() => actions.setPersonalStatus(goal.id, "active")}>
              {goal.status === "paused" ? "Resume" : "Restore"}
            </Button>
          ) : (
            <>
              {goal.status === "active" && (
                <Button variant="ghost" icon={<Pause className="h-4 w-4" />} onClick={() => actions.setPersonalStatus(goal.id, "paused")}>
                  Pause
                </Button>
              )}
              <Button variant="ghost" icon={<Archive className="h-4 w-4" />} onClick={() => actions.setPersonalStatus(goal.id, "archived")}>
                Archive
              </Button>
              {goal.status === "active" && goal.measurement !== "completion" && (
                <Button variant="secondary" icon={<Check className="h-4 w-4" />} onClick={() => actions.completePersonal(goal.id)}>
                  Mark complete
                </Button>
              )}
              {logs && goal.status === "active" && (
                <Button icon={<Plus className="h-4 w-4" />} onClick={() => openProgress(goal.id)}>
                  {goal.measurement === "completion" ? "Mark done" : "Log progress"}
                </Button>
              )}
            </>
          )}
        </>
      }
    >
      <div className="space-y-6">
        <div>
          <p className="text-figure tabular">{p.percent}%</p>
          <p className="mb-2 text-body text-muted">{p.label}</p>
          <ProgressBar value={p.percent} tone={p.done ? "success" : "accent"} label={`${goal.title} progress`} height={10} />
        </div>
        <div className="flex flex-wrap gap-2">
          <PriorityBadge priority={goal.priority} />
          <Badge tone={goal.status === "completed" ? "success" : "neutral"}>{goal.status}</Badge>
          {goal.deadline && <Badge>Due {app.fmtDate(goal.deadline)}</Badge>}
        </div>

        {goal.measurement === "milestone" && (
          <section aria-label="Milestones">
            <h3 className="mb-2 text-body font-semibold">Milestones</h3>
            <ul className="space-y-1">
              {(goal.milestones ?? []).map((m) => (
                <li key={m.id}>
                  <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl px-2 hover:bg-surface">
                    <input type="checkbox" checked={!!m.doneAt} onChange={() => actions.toggleMilestone(goal.id, m.id)} className="h-5 w-5 accent-[rgb(var(--success))]" disabled={goal.status === "archived"} />
                    <span className={cn("text-body", m.doneAt && "text-muted line-through")}>{m.title}</span>
                    {m.doneAt && <span className="ml-auto text-label text-muted">{app.fmtStamp(m.doneAt)}</span>}
                  </label>
                </li>
              ))}
            </ul>
            {goal.status !== "archived" && (
              <form
                className="mt-2 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (ms.trim() && actions.addMilestone(goal.id, ms).ok) setMs("");
                }}
              >
                <input aria-label="New milestone" value={ms} onChange={(e) => setMs(e.target.value)} placeholder="Add a milestone" className="h-10 w-full rounded-xl border border-line bg-bg px-3 text-body focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25" />
                <Button type="submit" variant="secondary">
                  Add
                </Button>
              </form>
            )}
          </section>
        )}

        {logs && (
          <section aria-label="Progress history">
            <h3 className="mb-2 text-body font-semibold">Progress history</h3>
            {entries.length === 0 ? (
              <p className="text-body text-muted">Nothing logged yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {entries.map((e) => (
                  <li key={e.id} className="flex items-center gap-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className={cn("truncate text-body", reversed.has(e.id) && "text-muted line-through")}>{e.note || "Progress"}</p>
                      <p className="text-label text-muted">{app.fmtDate(e.date)}{e.reversesId ? " · reversal" : ""}</p>
                    </div>
                    <span className={cn("tabular text-body font-medium", e.delta < 0 ? "text-danger" : "text-success")}>
                      {e.delta > 0 ? "+" : ""}
                      {e.delta} {goal.unit ?? ""}
                    </span>
                    {!e.reversesId && !reversed.has(e.id) && (
                      <IconButton label="Undo this entry" size="sm" onClick={() => actions.reverseProgress(e.id)}>
                        <RotateCcw className="h-3.5 w-3.5" />
                      </IconButton>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </Overlay>
  );
}
