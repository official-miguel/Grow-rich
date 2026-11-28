"use client";

import { BarChart3 } from "lucide-react";
import { useMemo, useState } from "react";
import { StreakStats } from "@/components/consistency/chain-calendar";
import { PageHeader } from "@/components/layout/page-header";
import { Input, Segmented } from "@/components/ui/form";
import { Card, EmptyState, ProgressBar } from "@/components/ui/misc";
import { useApp, type AppView } from "@/hooks/use-app";
import { financialProgress, txsForGoal } from "@/features/financial-goals/calc";
import { activityInsights, rangeFor } from "@/features/insights/stats";
import { personalProgress } from "@/features/personal-goals/progress";
import { addDays, parseDate } from "@/lib/dates";
import { cn } from "@/lib/cn";

type Preset = "7" | "30" | "90" | "custom";

export default function InsightsPage() {
  const app = useApp();
  if (!app) return null;
  return <Page app={app} />;
}

function Page({ app }: { app: AppView }) {
  const [preset, setPreset] = useState<Preset>("30");
  const [from, setFrom] = useState(addDays(app.today, -29));
  const [to, setTo] = useState(app.today);
  const r = preset === "custom" ? { from, to } : rangeFor(preset, app.today);
  const valid = r.from <= r.to && r.to <= addDays(r.from, 365);
  const ins = useMemo(() => (valid ? activityInsights(app.state, r.from, r.to, app.nowMs, app.state.profile.weekStart) : null), [app.state, app.nowMs, r.from, r.to, valid]);

  const fin = app.state.goals.filter((g) => g.kind === "financial" && g.status !== "archived");
  const per = app.state.goals.filter((g) => g.kind === "personal" && g.status !== "archived");
  const hasData = app.state.occurrences.length > 0 || fin.length > 0 || per.length > 0;
  const maxDay = Math.max(1, ...(ins?.days.map((d) => d.scheduled) ?? [1]));

  return (
    <>
      <PageHeader eyebrow="Insights" title="Insights" subtitle="Calculated from your real records." />
      {!hasData ? (
        <Card className="p-6">
          <EmptyState icon={<BarChart3 className="h-6 w-6" />} title="Nothing to measure yet" description="Add activities and goals, and your insights will appear here." />
        </Card>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-end gap-3">
            <Segmented label="Date range" value={preset} onChange={setPreset} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }, { value: "custom", label: "Custom" }]} />
            {preset === "custom" && (
              <>
                <Input label="From" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
                <Input label="To" type="date" value={to} min={from} max={app.today} onChange={(e) => setTo(e.target.value)} />
              </>
            )}
          </div>
          {!valid && <p role="alert" className="text-body text-danger">Choose a valid range of up to one year.</p>}

          <StreakStats app={app} />

          {ins && (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  ["Completed", ins.completed],
                  ["Missed", ins.missed],
                  ["Still open", ins.open],
                  ["Completion rate", ins.rate === null ? "—" : `${ins.rate}%`],
                ].map(([l, v]) => (
                  <Card key={l as string} className="p-4">
                    <p className="eyebrow text-[10px] text-muted">{l}</p>
                    <p className="mt-1 text-section tabular">{v}</p>
                  </Card>
                ))}
              </div>

              <Card className="p-5">
                <h2 className="mb-1 text-card">Daily activity</h2>
                <p className="mb-4 text-label text-muted">Each bar is a day: completed, missed and still open.</p>
                <div className="flex h-40 items-end gap-[3px] overflow-x-auto" role="img" aria-label={`Daily activity bars for ${r.from} to ${r.to}`}>
                  {ins.days.map((d) => {
                    const h = (n: number) => `${(n / maxDay) * 100}%`;
                    const open = d.scheduled - d.completed - d.missed;
                    return (
                      <div key={d.date} title={`${d.date}: ${d.completed} done, ${d.missed} missed`} className="flex h-full min-w-[6px] flex-1 flex-col justify-end gap-px">
                        <div className="rounded-sm bg-line" style={{ height: h(open) }} />
                        <div className="rounded-sm bg-danger" style={{ height: h(d.missed) }} />
                        <div className="rounded-sm bg-accent" style={{ height: h(d.completed) }} />
                      </div>
                    );
                  })}
                </div>
                <div className="mt-2 flex items-center gap-4 text-label text-muted">
                  <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-accent" />Completed</span>
                  <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-danger" />Missed</span>
                  <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-line" />Open</span>
                </div>
              </Card>

              <Card className="p-5">
                <h2 className="mb-3 text-card">Weekly completion</h2>
                <ul className="space-y-3">
                  {ins.weeks.map((w) => (
                    <li key={w.weekStart} className="grid grid-cols-[110px,1fr,56px] items-center gap-3 text-body">
                      <span className="text-muted">Week of {app.fmtDate(w.weekStart, { year: false })}</span>
                      <ProgressBar value={w.rate ?? 0} tone={w.rate === null ? "accent" : w.rate >= 80 ? "success" : w.rate >= 50 ? "warning" : "danger"} label={`Completion week of ${w.weekStart}`} />
                      <span className={cn("text-right tabular", w.rate === null && "text-muted")}>{w.rate === null ? "—" : `${w.rate}%`}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            </>
          )}

          <div className="grid gap-6 md:grid-cols-2">
            <Card className="p-5">
              <h2 className="mb-3 text-card">Financial progress</h2>
              {fin.length === 0 ? <p className="text-body text-muted">No financial goals yet.</p> : (
                <ul className="space-y-4">
                  {fin.map((g) => {
                    const p = financialProgress(g.targetMinor!, txsForGoal(app.state.transactions, g.id));
                    return (
                      <li key={g.id}>
                        <div className="mb-1 flex justify-between text-body"><span className="truncate">{g.title}</span><span className="tabular text-muted">{p.percent}%</span></div>
                        <ProgressBar value={p.percent} tone={p.reached ? "success" : "accent"} label={`${g.title} progress`} />
                        <p className="mt-1 text-label text-muted tabular">{app.fmtMoney(p.netMinor, g.currency!)} of {app.fmtMoney(g.targetMinor!, g.currency!)}</p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
            <Card className="p-5">
              <h2 className="mb-3 text-card">Personal goal progress</h2>
              {per.length === 0 ? <p className="text-body text-muted">No personal goals yet.</p> : (
                <ul className="space-y-4">
                  {per.map((g) => {
                    const p = personalProgress(g, app.state.progress);
                    return (
                      <li key={g.id}>
                        <div className="mb-1 flex justify-between text-body"><span className="truncate">{g.title}</span><span className="tabular text-muted">{p.percent}%</span></div>
                        <ProgressBar value={p.percent} tone={p.done ? "success" : "accent"} label={`${g.title} progress`} />
                        <p className="mt-1 text-label text-muted">{p.label}</p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>
          <p className="text-label text-muted">Range: {parseDate(r.from).d}/{parseDate(r.from).m} to {parseDate(r.to).d}/{parseDate(r.to).m}. Open items aren&apos;t counted as missed.</p>
        </div>
      )}
    </>
  );
}
