"use client";

import { Moon } from "lucide-react";
import { useEffect, useState } from "react";
import { useUI } from "@/components/layout/ui-context";
import { Button } from "@/components/ui/button";
import { Input, Segmented } from "@/components/ui/form";
import { Overlay } from "@/components/ui/overlay";
import { Eyebrow } from "@/components/ui/app-bits";
import { Badge, Card } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { REST_DAYS_PER_MONTH, REST_LABEL, REST_REASONS, restDaysInMonth } from "@/features/rest-days/rest";
import { useActions } from "@/hooks/use-actions";
import type { AppView } from "@/hooks/use-app";
import { addDays, formatLongDate, monthName, parseDate } from "@/lib/dates";
import { declareRestDay } from "@/lib/services/rest-service";
import type { RestReason } from "@/types";

/** Would declaring this date work right now? Runs the real rules without changing anything. */
export function restCheck(app: AppView, date: string): { ok: true } | { ok: false; code: string; message: string } {
  const r = declareRestDay(app.state, { date, reason: "rest" }, { nowMs: app.nowMs, uid: () => "check" });
  return r.ok ? { ok: true } : { ok: false, code: r.error.code, message: r.error.message };
}

export const REST_TINT = "#7C5CFF";

/** Take a rest day: say it in advance, pick why, and see how many are left this month. */
export function RestDayDialog({ app }: { app: AppView }) {
  const { ui, close } = useUI();
  const f = ui.restForm;
  const actions = useActions();
  const toast = useToast();
  const [reason, setReason] = useState<RestReason>("rest");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (f) {
      setReason("rest");
      setNote("");
      setError("");
    }
  }, [f]);

  const date = f?.date ?? app.today;
  const month = monthName(parseDate(date).m);
  const left = REST_DAYS_PER_MONTH - restDaysInMonth(app.state.profile.restDays, date);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = actions.declareRestDay({ date, reason, note });
    if (!r.ok) {
      setError(r.error.message);
      return;
    }
    toast.success(`${formatLongDate(date)} is a rest day. Your chain is safe.`);
    close("restForm");
  }

  return (
    <Overlay
      open={!!f}
      onClose={() => close("restForm")}
      title="Take a rest day"
      description={formatLongDate(date)}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={() => close("restForm")}>
            Not now
          </Button>
          <Button type="submit" form="rest-form" variant="ink" disabled={left <= 0} icon={<Moon className="h-4 w-4" />}>
            Take a rest day
          </Button>
        </>
      }
    >
      <form id="rest-form" onSubmit={submit} className="space-y-4" noValidate>
        <p className="text-body text-muted">A rest day is declared ahead of time. Required activities on it don&apos;t count, so your chain neither breaks nor grows. It can&apos;t be used to erase a day that already went red.</p>
        <div>
          <p className="mb-1.5 text-label font-medium text-muted">Why?</p>
          <Segmented label="Reason" value={reason} onChange={setReason} options={REST_REASONS.map((r) => ({ value: r, label: REST_LABEL[r] }))} />
        </div>
        <Input label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. Flu, family trip" />
        <p className={left > 0 ? "text-label text-muted" : "text-label text-danger"} role="status">
          {left > 0 ? `${left} of ${REST_DAYS_PER_MONTH} rest days left in ${month}.` : `You've used your ${REST_DAYS_PER_MONTH} rest days for ${month}.`}
        </p>
        {error && (
          <p role="alert" className="text-label text-danger">
            {error}
          </p>
        )}
      </form>
    </Overlay>
  );
}

/** The Chain page card: what is left this month, the rest days coming up, and a way to plan one. */
export function RestDaysCard({ app }: { app: AppView }) {
  const { openRestDay } = useUI();
  const actions = useActions();
  const toast = useToast();
  const upcoming = app.state.profile.restDays.filter((r) => r.date >= app.today);
  const left = REST_DAYS_PER_MONTH - restDaysInMonth(app.state.profile.restDays, app.today);
  const tomorrow = addDays(app.today, 1);
  return (
    <Card className="space-y-3 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <Eyebrow className="flex items-center gap-2">
            <Moon className="h-4 w-4" aria-hidden /> Rest days
          </Eyebrow>
          <p className="mt-1 text-body text-muted">
            Sick, travelling or just need a break? Declare it ahead and your chain stays safe. {Math.max(0, left)} of {REST_DAYS_PER_MONTH} left in {monthName(parseDate(app.today).m)}.
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => openRestDay(restCheck(app, app.today).ok ? app.today : tomorrow)}>
          Plan one
        </Button>
      </div>
      {upcoming.length > 0 && (
        <ul className="divide-y divide-line">
          {upcoming.map((r) => (
            <li key={r.date} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="text-body font-medium">{formatLongDate(r.date)}</p>
                <p className="text-label text-muted">
                  <Badge>{REST_LABEL[r.reason]}</Badge>
                  {r.note && <span className="ml-2">{r.note}</span>}
                </p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  const res = actions.cancelRestDay(r.date);
                  if (res.ok) toast.success("Rest day cancelled. The normal rules apply to that day again.");
                  else toast.error(res.error.message);
                }}
              >
                Cancel
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** In a day's detail: its rest-day state, and the right action (take it, or cancel it). */
export function RestBlock({ app, date }: { app: AppView; date: string }) {
  const { openRestDay } = useUI();
  const actions = useActions();
  const toast = useToast();
  const rest = app.state.profile.restDays.find((r) => r.date === date) ?? null;
  if (rest) {
    return (
      <div className="rounded-2xl p-3" style={{ background: `${REST_TINT}14` }}>
        <p className="flex items-center gap-2 text-body font-semibold" style={{ color: REST_TINT }}>
          <Moon className="h-4 w-4" aria-hidden /> Rest day · {REST_LABEL[rest.reason]}
        </p>
        {rest.note && <p className="mt-0.5 text-body text-muted">{rest.note}</p>}
        <p className="mt-0.5 text-label text-muted">Required activities don&apos;t count on this day, so your chain is safe.</p>
        {date >= app.today && (
          <Button
            size="sm"
            variant="secondary"
            className="mt-2"
            onClick={() => {
              const res = actions.cancelRestDay(date);
              if (res.ok) toast.success("Rest day cancelled. The normal rules apply to that day again.");
              else toast.error(res.error.message);
            }}
          >
            Cancel rest day
          </Button>
        )}
      </div>
    );
  }
  if (date < app.today) return null;
  const check = restCheck(app, date);
  if (check.ok) {
    return (
      <Button size="sm" variant="secondary" icon={<Moon className="h-4 w-4" />} onClick={() => openRestDay(date)}>
        Take a rest day
      </Button>
    );
  }
  return <p className="text-label text-muted">{check.message}</p>;
}
