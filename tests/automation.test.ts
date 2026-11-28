import { describe, expect, it } from "vitest";
import { STARTER_PACKS } from "@/features/activities/packs";
import { parseQuickAdd } from "@/features/activities/quick-add";
import { goalPace } from "@/features/financial-goals/calc";
import { weeklyReview } from "@/features/insights/review";
import { completeOccurrence, createActivity } from "@/lib/services/activity-service";
import { activityInputSchema } from "@/lib/validation/schemas";
import type { FinancialTransaction } from "@/types";
import { base, ctxAt, ok, stateIn } from "./helpers";

const tx = (id: string, date: string, amountMinor: number, type: FinancialTransaction["type"] = "contribution", reversesId: string | null = null): FinancialTransaction => ({
  id, goalId: "g", type, amountMinor, date, description: "", createdAt: date + "T08:00:00Z", reversesId, idempotencyKey: null,
});

describe("goal pace (from the ledger only)", () => {
  const goal = { targetMinor: 100000, deadline: "2025-04-30" };

  it("behind: asks what is needed per week and says the current pace misses the date", () => {
    const p = goalPace(goal, [tx("a", "2025-03-20", 20000)], "2025-03-31");
    expect(p.status).toBe("behind");
    expect(p.daysLeft).toBe(30);
    expect(p.neededPerWeekMinor).toBe(18667); // ceil(80000 * 7 / 30)
    expect(p.recentPerWeekMinor).toBe(5000);
    expect(p.projectedDate! > "2025-04-30").toBe(true);
    expect(p.suggestedMinor).toBe(18667);
    expect(p.lastContributionMinor).toBe(20000);
  });

  it("on track when the last 28 days' pace reaches the target in time", () => {
    const p = goalPace(goal, [tx("a", "2025-03-10", 30000), tx("b", "2025-03-25", 30000)], "2025-03-31");
    expect(p.status).toBe("on_track");
    expect(p.projectedDate! <= "2025-04-30").toBe(true);
  });

  it("old savings do not count as recent pace", () => {
    const p = goalPace(goal, [tx("a", "2025-01-01", 50000)], "2025-03-31");
    expect(p.recentPerWeekMinor).toBe(0);
    expect(p.projectedDate).toBeNull();
    expect(p.status).toBe("behind");
  });

  it("never asks for more than what is left, even in the final days", () => {
    const p = goalPace({ targetMinor: 100000, deadline: "2025-04-02" }, [tx("a", "2025-03-30", 90000)], "2025-03-31");
    expect(p.neededPerWeekMinor).toBe(10000);
    expect(p.suggestedMinor).toBe(10000);
  });

  it("no deadline, overdue and reached are handled, and with no deadline it falls back to the usual amount", () => {
    const none = goalPace({ targetMinor: 100000, deadline: null }, [tx("a", "2025-03-20", 12000)], "2025-03-31");
    expect(none).toMatchObject({ status: "no_deadline", daysLeft: null, neededPerWeekMinor: null, suggestedMinor: 12000 });
    expect(goalPace({ targetMinor: 100000, deadline: "2025-03-01" }, [], "2025-03-31").status).toBe("overdue");
    const done = goalPace(goal, [tx("a", "2025-03-20", 100000)], "2025-03-31");
    expect(done).toMatchObject({ status: "reached", suggestedMinor: null });
  });

  it("withdrawals lower the pace, and a reversed contribution is never offered as 'same as last time'", () => {
    const p = goalPace(goal, [tx("a", "2025-03-20", 20000), tx("b", "2025-03-22", 5000, "withdrawal"), tx("c", "2025-03-25", 9000), tx("r", "2025-03-26", -9000, "adjustment", "c")], "2025-03-31");
    expect(p.recentPerWeekMinor).toBe(3750); // (20000 - 5000 + 9000 - 9000) per 4 weeks
    expect(p.lastContributionMinor).toBe(20000);
  });
});

describe("weekly review (automatic)", () => {
  const daily = { freq: "daily" as const, interval: 1, weekdays: [], until: null };
  function week() {
    // Daily 09:00-10:00 from Mon 3 Mar. Done Mon, Tue, Wed, Fri. Missed Thu, Sat, Sun.
    let s = ok(createActivity(stateIn(), { ...base, title: "Gym", startDate: "2025-03-03", startTime: "09:00", endTime: "10:00", recurrence: daily }, ctxAt("2025-03-03", "06:00"))).state;
    for (const d of ["2025-03-03", "2025-03-04", "2025-03-05", "2025-03-07"]) s = ok(completeOccurrence(s, s.occurrences.find((o) => o.date === d)!.id, {}, ctxAt(d, "09:30"))).state;
    return s;
  }
  const now = ctxAt("2025-03-12", "08:00").nowMs;

  it("summarises the last full week with a headline, hardest and best day, and the activity missed most", () => {
    const r = weeklyReview(week(), "2025-03-12", now, 1)!;
    expect(r).toMatchObject({ weekStart: "2025-03-03", weekEnd: "2025-03-09", completed: 4, missed: 3, rate: 57.1, prevRate: null, delta: null, hardestDay: "2025-03-06", bestDay: "2025-03-03" });
    expect(r.headline).toBe("4 of 7 done (57%).");
    expect(r.topMissed).toEqual({ title: "Gym", count: 3 });
    expect(r.tip).toMatch(/“Gym” was missed 3 times/);
  });

  it("compares with the week before", () => {
    let s = week();
    s = ok(createActivity(s, { ...base, title: "Read", startDate: "2025-03-12", startTime: "09:00", endTime: "10:00", recurrence: daily }, ctxAt("2025-03-12", "06:00"))).state;
    // review the week of 10-16 Mar from Mon 17 Mar: nothing done in it, so it is all misses, against 57.1% before
    const r = weeklyReview(s, "2025-03-18", ctxAt("2025-03-18", "08:00").nowMs, 1)!;
    expect(r.weekStart).toBe("2025-03-10");
    expect(r.prevRate).toBe(57.1);
    expect(r.delta).toBeLessThan(0);
    expect(r.headline).toMatch(/down \d+(\.\d)? points on the week before\.$/);
  });

  it("a clean week says so, and a week with nothing decided gives nothing to show", () => {
    let s = ok(createActivity(stateIn(), { ...base, title: "Gym", startDate: "2025-03-03", startTime: "09:00", endTime: "10:00", recurrence: daily }, ctxAt("2025-03-03", "06:00"))).state;
    for (let i = 3; i <= 9; i++) {
      const d = `2025-03-${String(i).padStart(2, "0")}`;
      s = ok(completeOccurrence(s, s.occurrences.find((o) => o.date === d)!.id, {}, ctxAt(d, "09:30"))).state;
    }
    const r = weeklyReview(s, "2025-03-12", now, 1)!;
    expect(r.headline).toBe("A clean week: all 7 done.");
    expect(r.tip).toMatch(/went best/);
    expect(weeklyReview(s, "2025-03-05", ctxAt("2025-03-05", "08:00").nowMs, 1)).toBeNull(); // the week before had nothing
    expect(weeklyReview(stateIn(), "2025-03-12", now, 1)).toBeNull();
  });
});

describe("starter packs", () => {
  it("every line parses into a valid, optional activity that the real rules accept", () => {
    let s = stateIn();
    const ctx = ctxAt("2025-03-05", "14:00");
    for (const pack of STARTER_PACKS) {
      expect(pack.lines.length).toBeGreaterThan(0);
      for (const line of pack.lines) {
        const { input } = parseQuickAdd(line, { today: "2025-03-05", nowTime: "14:00", defaultReminder: 10 });
        expect(input, line).not.toBeNull();
        expect(activityInputSchema.safeParse(input).success, line).toBe(true);
        expect(input!.required, line).toBe(false); // a routine never touches the chain until you decide it should
        expect(input!.endTime, line).not.toBeNull();
        s = ok(createActivity(s, input!, ctx)).state;
      }
    }
    expect(s.series).toHaveLength(STARTER_PACKS.flatMap((p) => p.lines).length);
  });
});
