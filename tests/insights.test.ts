import { describe, expect, it } from "vitest";
import { activityInsights } from "@/features/insights/stats";
import { completeOccurrence, createActivity } from "@/lib/services/activity-service";
import { base, ctxAt, ok, stateIn } from "./helpers";

describe("insights are computed from records", () => {
  it("counts completed, missed and open separately; open items never lower the rate", () => {
    const daily = { freq: "daily" as const, interval: 1, weekdays: [], until: null };
    let s = ok(createActivity(stateIn(), { ...base, title: "T", startDate: "2025-03-10", startTime: "09:00", endTime: "10:00", recurrence: daily }, ctxAt("2025-03-10", "06:00"))).state;
    const done = (d: string) => {
      s = ok(completeOccurrence(s, s.occurrences.find((o) => o.date === d)!.id, {}, ctxAt(d, "09:30"))).state;
    };
    done("2025-03-10");
    done("2025-03-11"); // 12th missed; 13th open (now = 13th 08:00)
    const now = ctxAt("2025-03-13", "08:00").nowMs;
    const r = activityInsights(s, "2025-03-10", "2025-03-13", now);
    expect(r).toMatchObject({ completed: 2, missed: 1, open: 1, rate: 66.7 });
    expect(r.days.map((d) => [d.completed, d.missed])).toEqual([[1, 0], [1, 0], [0, 1], [0, 0]]);
    expect(r.weeks[0].rate).toBe(66.7);
  });
  it("returns a null rate when nothing is decided yet", () => {
    const r = activityInsights(stateIn(), "2025-03-10", "2025-03-16", ctxAt("2025-03-16", "08:00").nowMs);
    expect(r.rate).toBeNull();
    expect(r.completed + r.missed).toBe(0);
  });
});
