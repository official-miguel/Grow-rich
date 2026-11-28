"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/form";
import { Overlay } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import { useUI } from "@/components/layout/ui-context";
import { useActions } from "@/hooks/use-actions";
import type { AppView } from "@/hooks/use-app";
import { CURRENCIES, minorToDecimalString, parseMoney } from "@/lib/currency";
import { txsForGoal, financialProgress, goalPace } from "@/features/financial-goals/calc";
import { cn } from "@/lib/cn";
import type { Priority } from "@/types";

export const GOAL_CATEGORIES = ["General", "Equipment", "Home", "Travel", "Education", "Safety", "Vehicle", "Business", "Other"];

export function FinancialGoalForm({ app }: { app: AppView }) {
  const { ui, close } = useUI();
  const f = ui.financialForm;
  const goal = f?.goalId ? app.state.goals.find((g) => g.id === f.goalId) : undefined;
  const actions = useActions();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [target, setTarget] = useState("");
  const [currency, setCurrency] = useState(app.state.profile.currency);
  const [deadline, setDeadline] = useState("");
  const [priority, setPriority] = useState<Priority>("medium");
  const [category, setCategory] = useState("General");
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!f) return;
    setErrors({});
    if (goal) {
      setTitle(goal.title);
      setDescription(goal.description);
      setCurrency(goal.currency!);
      setTarget(minorToDecimalString(goal.targetMinor!, goal.currency!));
      setDeadline(goal.deadline ?? "");
      setPriority(goal.priority);
      setCategory(goal.category);
    } else {
      setTitle("");
      setDescription("");
      setTarget("");
      setCurrency(app.state.profile.currency);
      setDeadline("");
      setPriority("medium");
      setCategory("General");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f]);

  const hasTx = !!goal && app.state.transactions.some((t) => t.goalId === goal.id);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const minor = parseMoney(target, currency);
    if (minor === null) {
      setErrors({ targetMinor: `Enter an amount like 1500 or 1,500.50 (max ${CURRENCIES[currency].exponent} decimals)` });
      return;
    }
    const input = { title, description, targetMinor: minor, currency, deadline: deadline || null, priority, category, icon: goal?.icon ?? "target" };
    const r = goal ? actions.updateFinancialGoal(goal.id, input) : actions.createFinancialGoal(input);
    if (!r.ok) {
      setErrors(r.error.fields ?? {});
      toast.error(r.error.message);
      return;
    }
    toast.success(goal ? "Goal updated" : "Goal created");
    close("financialForm");
  }

  return (
    <Overlay
      open={!!f}
      onClose={() => close("financialForm")}
      title={goal ? "Edit financial goal" : "New financial goal"}
      description="Tracked manually — this is not a bank connection."
      footer={
        <>
          <Button variant="ghost" onClick={() => close("financialForm")}>
            Cancel
          </Button>
          <Button type="submit" form="fin-form">
            {goal ? "Save" : "Create goal"}
          </Button>
        </>
      }
    >
      <form id="fin-form" onSubmit={submit} className="space-y-4" noValidate>
        <Input label="Goal name" value={title} onChange={(e) => setTitle(e.target.value)} error={errors.title} placeholder="e.g. New laptop" data-autofocus />
        <div className="grid grid-cols-[1fr,120px] gap-3">
          <Input label="Target amount" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} error={errors.targetMinor} placeholder="0.00" className="tabular" />
          <Select label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)} disabled={hasTx} hint={hasTx ? "Locked: money recorded" : undefined}>
            {Object.values(CURRENCIES).map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}
              </option>
            ))}
          </Select>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Select label="Priority" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </Select>
          <Select label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
            {Array.from(new Set([...GOAL_CATEGORIES, category])).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
          <Input label="Target date" type="date" value={deadline} min={app.today} onChange={(e) => setDeadline(e.target.value)} error={errors.deadline} />
        </div>
        <Textarea label="Description" value={description} onChange={(e) => setDescription(e.target.value)} />
      </form>
    </Overlay>
  );
}

export function TransactionForm({ app }: { app: AppView }) {
  const { ui, close } = useUI();
  const f = ui.txForm;
  const goal = f ? app.state.goals.find((g) => g.id === f.goalId) : undefined;
  const actions = useActions();
  const toast = useToast();
  const [type, setType] = useState<"contribution" | "withdrawal" | "adjustment">("contribution");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(app.today);
  const [desc, setDesc] = useState("");
  const [sign, setSign] = useState<"+" | "-">("+");
  const [errors, setErrors] = useState<Record<string, string>>({});
  // One key per open dialog: a double-click or retry can never record the same entry twice.
  const [key, setKey] = useState("");

  useEffect(() => {
    if (f) {
      setType(f.type ?? "contribution");
      setAmount("");
      setDate(app.today);
      setDesc("");
      setSign("+");
      setErrors({});
      setKey(crypto.randomUUID());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f]);

  if (!goal) return <Overlay open={false} onClose={() => {}} title="">{null}</Overlay>;
  const cur = goal.currency!;
  const goalTxs = txsForGoal(app.state.transactions, goal.id);
  const progress = financialProgress(goal.targetMinor!, goalTxs);
  const pace = goalPace(goal, goalTxs, app.today);
  // One-tap amounts for a contribution. They only fill the field: nothing is recorded until you press Record.
  const quick: Array<{ label: string; minor: number }> = [];
  if (type === "contribution") {
    if (pace.suggestedMinor) quick.push({ label: pace.neededPerWeekMinor ? "Needed per week" : "Same as last time", minor: pace.suggestedMinor });
    if (pace.lastContributionMinor && pace.lastContributionMinor !== pace.suggestedMinor) quick.push({ label: "Same as last time", minor: pace.lastContributionMinor });
    if (progress.remainingMinor > 0 && !quick.some((q) => q.minor === progress.remainingMinor)) quick.push({ label: "The rest", minor: progress.remainingMinor });
  }

  const typed = parseMoney(amount, cur);
  const recordLabel = typed ? `${type === "withdrawal" ? "Withdraw" : type === "adjustment" ? "Adjust" : "Add"} · ${app.fmtMoney(Math.abs(typed), cur)}` : "Record";

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const minor = parseMoney(amount, cur);
    if (minor === null || minor === 0) {
      setErrors({ amount: "Enter a valid amount" });
      return;
    }
    const signed = type === "adjustment" && sign === "-" ? -Math.abs(minor) : type === "adjustment" ? Math.abs(minor) : Math.abs(minor);
    const r = actions.recordTransaction({ goalId: goal!.id, type, amountMinor: signed, date, description: desc, idempotencyKey: key });
    if (!r.ok) {
      setErrors({ ...(r.error.fields ?? {}), amount: r.error.fields?.amount ?? r.error.fields?.date ?? r.error.message });
      toast.error(r.error.message);
      return;
    }
    toast.success(r.duplicate ? "Already recorded" : r.goalCompleted ? "🎉 Goal reached!" : "Recorded");
    close("txForm");
  }

  return (
    <Overlay
      open={!!f}
      onClose={() => close("txForm")}
      title="Record transaction"
      description={`${goal.title} · saved so far ${app.fmtMoney(progress.netMinor, cur)}`}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={() => close("txForm")}>
            Cancel
          </Button>
          <Button type="submit" form="tx-form" variant="ink">
            {recordLabel}
          </Button>
        </>
      }
    >
      <form id="tx-form" onSubmit={submit} className="space-y-4" noValidate>
        <Select label="Type" value={type} onChange={(e) => setType(e.target.value as typeof type)}>
          <option value="contribution">Contribution (add money)</option>
          <option value="withdrawal">Withdrawal (take money out)</option>
          <option value="adjustment">Adjustment (correction)</option>
        </Select>
        <div className="grid grid-cols-[auto,1fr] items-end gap-2">
          {type === "adjustment" && (
            <Select label="Sign" value={sign} onChange={(e) => setSign(e.target.value as "+" | "-")} wrapperClassName="w-20">
              <option value="+">+</option>
              <option value="-">−</option>
            </Select>
          )}
          <Input label={`Amount (${cur})`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={errors.amount} placeholder="0.00" className="tabular" wrapperClassName={type === "adjustment" ? "" : "col-span-2"} data-autofocus />
        </div>
        {quick.length > 0 && (
          <div className="-mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Suggested amounts">
            {quick.map((q) => {
              const chosen = amount === minorToDecimalString(q.minor, cur);
              return (
                <button
                  key={q.label}
                  type="button"
                  aria-pressed={chosen}
                  onClick={() => (setAmount(minorToDecimalString(q.minor, cur)), setErrors({}))}
                  className={cn("rounded-full border px-3 py-1.5 text-label font-medium transition-colors", chosen ? "border-fg bg-fg text-bg" : "border-line bg-bg text-fg hover:border-fg/40")}
                >
                  <span className={chosen ? "text-white" : "text-fg"}>{q.label}</span> <span className={cn("tabular", chosen ? "text-white/70" : "text-muted")}>{app.fmtMoney(q.minor, cur)}</span>
                </button>
              );
            })}
          </div>
        )}
        <Input label="Date" type="date" max={app.today} value={date} onChange={(e) => setDate(e.target.value)} error={errors.date} />
        <Input label="Note (optional)" value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={300} />
        <p className="text-label text-muted">Confirmed entries are never edited. If you make a mistake, reverse it and a correction is added to the history.</p>
      </form>
    </Overlay>
  );
}
