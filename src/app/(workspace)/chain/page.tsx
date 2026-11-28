"use client";

import { ChainCalendar, StreakStats } from "@/components/consistency/chain-calendar";
import { PageHeader } from "@/components/layout/page-header";
import { Card } from "@/components/ui/misc";
import { useApp } from "@/hooks/use-app";

export default function ChainPage() {
  const app = useApp();
  if (!app) return null;
  return (
    <>
      <PageHeader eyebrow="Consistency" title="My Chain" subtitle="One missed required activity makes the entire day red." />
      <div className="space-y-6">
        <StreakStats app={app} />
        <Card className="p-4 sm:p-6">
          <ChainCalendar app={app} />
        </Card>
        <Card className="space-y-2 p-5 text-body text-muted">
          <p className="eyebrow text-muted">How your chain works</p>
          <ul className="list-disc space-y-1 pl-5">
            <li><b className="text-success">Green</b>: every required activity that day was completed.</li>
            <li><b className="text-danger">Red</b>: at least one required activity wasn&apos;t completed by its deadline (its end time, or the end of the day if it has none).</li>
            <li><b className="text-warning">In progress</b>: a required activity is still open. Red always wins over pending.</li>
            <li><b>Neutral</b>: nothing required. It doesn&apos;t count as green, and it neither extends nor breaks your streak.</li>
            <li>Optional, cancelled and rescheduled-away activities never affect the day. Past results can only change through an audited correction.</li>
          </ul>
        </Card>
      </div>
    </>
  );
}
