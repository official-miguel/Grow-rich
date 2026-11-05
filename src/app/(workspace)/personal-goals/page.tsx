"use client";

import { Plus, Target } from "lucide-react";
import { useState } from "react";
import { PriorityBadge } from "@/components/goals/goal-bits";
import { useUI } from "@/components/layout/ui-context";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/form";
import { Badge, Card, EmptyState, ProgressBar } from "@/components/ui/misc";
import { useApp, type AppView } from "@/hooks/use-app";
import { PRIORITY_RANK } from "@/features/financial-goals/calc";
import { personalProgress } from "@/features/personal-goals/progress";

type Filter = "active" | "paused" | "completed" | "archived";

export default function PersonalGoalsPage() {
  const app = useApp();
  if (!app) return null;
  return <Page app={app} />;
}

function Page({ app }: { app: AppView }) {
  const ui = useUI();
  const [filter, setFilter] = useState<Filter>("active");
  const all = app.state.goals.filter((g) => g.kind === "personal");
  const shown = all.filter((g) => g.status === filter).sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999"));
  return (
    <>
      <PageHeader
        title="Personal Goals"
        subtitle="Progress only moves when you say it does."
        actions={
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => ui.openPersonalForm()}>
            New goal
          </Button>
        }
      />
      <div className="mb-4 overflow-x-auto">
        <Segmented
          label="Filter goals"
          value={filter}
          onChange={setFilter}
          options={(["active", "paused", "completed", "archived"] as Filter[]).map((f) => ({ value: f, label: `${f[0].toUpperCase()}${f.slice(1)} (${all.filter((g) => g.status === f).length})` }))}
        />
      </div>
      {shown.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            icon={<Target className="h-6 w-6" />}
            title={all.length === 0 ? "Every meaningful achievement starts somewhere." : `No ${filter} goals`}
            description={all.length === 0 ? "Read more, learn a skill, finish a project: choose how to measure it." : undefined}
            action={all.length === 0 ? <Button onClick={() => ui.openPersonalForm()}>Create your first goal</Button> : undefined}
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {shown.map((g) => {
            const p = personalProgress(g, app.state.progress);
            return (
              <Card key={g.id} interactive className="p-5" onClick={() => ui.openPersonalGoal(g.id)}>
                <div className="mb-3 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-card">{g.title}</p>
                    <p className="text-label text-muted">{g.category} · {g.measurement}</p>
                  </div>
                  <PriorityBadge priority={g.priority} />
                </div>
                <div className="mb-3">
                  <ProgressBar value={p.percent} tone={p.done ? "success" : "accent"} label={`${g.title} progress`} />
                </div>
                <div className="flex items-center justify-between text-label text-muted">
                  <span className="tabular">{p.label}</span>
                  <span className="flex gap-1">
                    {g.deadline && <Badge>Due {app.fmtDate(g.deadline, { year: false })}</Badge>}
                    <span className="tabular font-medium">{p.percent}%</span>
                  </span>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
