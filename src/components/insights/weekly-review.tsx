"use client";

import { Lightbulb, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Badge, Card } from "@/components/ui/misc";
import { IconButton } from "@/components/ui/button";
import { weeklyReview } from "@/features/insights/review";
import type { AppView } from "@/hooks/use-app";
import { weekdayName, weekdayOf } from "@/lib/dates";

const KEY = "pf:v1:review-dismissed";

/** Last week, reviewed automatically. Appears by itself when there is something honest to say; "Got it" hides it until next week. */
export function WeeklyReviewCard({ app }: { app: AppView }) {
  const review = useMemo(() => weeklyReview(app.state, app.today, app.nowMs, app.state.profile.weekStart), [app.state, app.today, app.nowMs]);
  const [dismissed, setDismissed] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(KEY));
    } catch {
      setDismissed(null);
    }
  }, []);
  if (!review || dismissed === undefined || dismissed === review.weekStart) return null;
  const day = (d: string) => weekdayName(weekdayOf(d), true);
  return (
    <Card className="p-5" aria-label="Last week's review">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-4">
          <p className="shrink-0 text-[44px] font-bold leading-none tracking-tight tabular">
            {Math.round(review.rate)}
            <span className="text-[22px] text-muted">%</span>
          </p>
          <div className="min-w-0">
            <p className="eyebrow text-muted">
              Last week · {app.fmtDate(review.weekStart, { year: false })} – {app.fmtDate(review.weekEnd, { year: false })}
            </p>
            <p className="mt-1 text-body font-semibold">{review.headline}</p>
          </div>
        </div>
        <IconButton
          label="Got it, hide until next week"
          onClick={() => {
            try {
              localStorage.setItem(KEY, review.weekStart);
            } catch {
              /* ignore */
            }
            setDismissed(review.weekStart);
          }}
        >
          <X className="h-4 w-4" />
        </IconButton>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {review.greenDays > 0 && (
          <Badge tone="success">
            {review.greenDays} green {review.greenDays === 1 ? "day" : "days"}
          </Badge>
        )}
        {review.redDays > 0 && (
          <Badge tone="danger">
            {review.redDays} red {review.redDays === 1 ? "day" : "days"}
          </Badge>
        )}
        {review.bestDay && <Badge>Best: {day(review.bestDay)}</Badge>}
        {review.hardestDay && <Badge tone="warning">Hardest: {day(review.hardestDay)}</Badge>}
      </div>
      {review.tip && (
        <p className="mt-3 flex items-start gap-2 text-body text-muted">
          <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
          {review.tip}
        </p>
      )}
    </Card>
  );
}
