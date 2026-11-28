import { describe, expect, it } from "vitest";
import { sanitizeRestDays } from "@/features/rest-days/rest";
import { activityInsights } from "@/features/insights/stats";
import { completeOccurrence, createActivity } from "@/lib/services/activity-service";
import { chainStats, evaluateDate } from "@/lib/services/consistency-service";
import { cancelRestDay, declareRestDay } from "@/lib/services/rest-service";
import { rowsToState, stateToRows } from "@/lib/sync/rows";
import { base, ctxAt, NONE, ok, stateIn } from "./helpers";

// 2025-03-10 is a Monday. One required activity every day, 09:00-10:00.
const daily = { freq: "daily" as const, interval: 1, weekdays: [], until: null };
function week() {
  let s = ok(createActivity(stateIn(), { ...base, title: "Gym", startDate: "2025-03-10", startTime: "09:00", endTime: "10:00", recurrence: daily }, ctxAt("2025-03-10", "06:00"))).state;
  return s;
}
const done = (s: ReturnType<typeof week>, d: string) => ok(completeOccurrence(s, s.occurrences.find((o) => o.date === d)!.id, {}, ctxAt(d, "09:30"))).state;

describe("declaring rest days", () => {
  it("a future day can be declared, and a missed required activity on it does not make it red", () => {
    let s = week();
    s = ok(declareRestDay(s, { date: "2025-03-12", reason: "sick" }, ctxAt("2025-03-10", "07:00"))).state;
    s = done(s, "2025-03-10");
    s = done(s, "2025-03-11");
    s = done(s, "2025-03-13"); // the 12th was never done
    const now = ctxAt("2025-03-14", "08:00").nowMs;
    const e = evaluateDate(s, "2025-03-12", now);
    expect(e.status).toBe("neutral");
    expect(e.reasons[0]).toMatch(/Rest day \(sick\)/);
    expect(s.auditLogs.some((a) => a.action === "rest_day.declared")).toBe(true);
    // the chain neither breaks nor grows on the rest day: green 10, 11, (rest 12), green 13 => 3
    expect(chainStats(s, now).currentStreak).toBe(3);
    expect(chainStats(s, now).redDays).toBe(0);
  });

  it("without the rest day the same week is red and the streak restarts", () => {
    let s = week();
    s = done(s, "2025-03-10");
    s = done(s, "2025-03-11");
    s = done(s, "2025-03-13");
    const now = ctxAt("2025-03-14", "08:00").nowMs;
    expect(evaluateDate(s, "2025-03-12", now).status).toBe("red");
    expect(chainStats(s, now).currentStreak).toBe(1);
  });

  it("never rewrites the past: a past day cannot be declared, and cannot be cancelled", () => {
    const s = week();
    const r = declareRestDay(s, { date: "2025-03-10", reason: "rest" }, ctxAt("2025-03-11", "08:00"));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("LOCKED");
    const declared = ok(declareRestDay(s, { date: "2025-03-11", reason: "rest" }, ctxAt("2025-03-10", "08:00"))).state;
    const c = cancelRestDay(declared, "2025-03-11", ctxAt("2025-03-12", "08:00"));
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.error.code).toBe("LOCKED");
  });

  it("today can only be a rest day while nothing required is decided", () => {
    const s = week();
    // nothing done yet, deadline (10:00) not reached
    expect(declareRestDay(s, { date: "2025-03-10", reason: "rest" }, ctxAt("2025-03-10", "08:00")).ok).toBe(true);
    // already completed
    const doneToday = done(s, "2025-03-10");
    const a = declareRestDay(doneToday, { date: "2025-03-10", reason: "rest" }, ctxAt("2025-03-10", "09:45"));
    expect(a.ok).toBe(false);
    // already missed (deadline passed)
    const b = declareRestDay(s, { date: "2025-03-10", reason: "rest" }, ctxAt("2025-03-10", "11:00"));
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.error.message).toMatch(/done or missed/);
  });

  it("allows two rest days a month, then refuses, and a new month starts fresh", () => {
    let s = week();
    const ctx = ctxAt("2025-03-10", "07:00");
    s = ok(declareRestDay(s, { date: "2025-03-20", reason: "rest" }, ctx)).state;
    s = ok(declareRestDay(s, { date: "2025-03-21", reason: "travel" }, ctx)).state;
    const third = declareRestDay(s, { date: "2025-03-22", reason: "rest" }, ctx);
    expect(third.ok).toBe(false);
    if (!third.ok) {
      expect(third.error.code).toBe("LIMIT");
      expect(third.error.message).toMatch(/March/);
    }
    expect(declareRestDay(s, { date: "2025-04-02", reason: "rest" }, ctx).ok).toBe(true);
    // cancelling one frees a slot
    s = ok(cancelRestDay(s, "2025-03-21", ctx)).state;
    expect(declareRestDay(s, { date: "2025-03-22", reason: "rest" }, ctx).ok).toBe(true);
  });

  it("refuses duplicates and bad input", () => {
    let s = week();
    const ctx = ctxAt("2025-03-10", "07:00");
    s = ok(declareRestDay(s, { date: "2025-03-20", reason: "rest" }, ctx)).state;
    expect(declareRestDay(s, { date: "2025-03-20", reason: "sick" }, ctx).ok).toBe(false);
    expect(declareRestDay(s, { date: "nope", reason: "rest" }, ctx).ok).toBe(false);
    expect(declareRestDay(s, { date: "2025-03-25", reason: "holiday" as never }, ctx).ok).toBe(false);
  });

  it("cancelling a future rest day brings back the normal rules", () => {
    let s = week();
    s = ok(declareRestDay(s, { date: "2025-03-12", reason: "rest" }, ctxAt("2025-03-10", "07:00"))).state;
    s = ok(cancelRestDay(s, "2025-03-12", ctxAt("2025-03-11", "07:00"))).state;
    expect(s.profile.restDays).toEqual([]);
    expect(evaluateDate(s, "2025-03-12", ctxAt("2025-03-13", "08:00").nowMs).status).toBe("red");
  });

  it("insights do not count what was not done on a rest day, but do count what was", () => {
    let s = week();
    s = ok(declareRestDay(s, { date: "2025-03-11", reason: "rest" }, ctxAt("2025-03-10", "07:00"))).state;
    s = ok(declareRestDay(s, { date: "2025-03-12", reason: "rest" }, ctxAt("2025-03-10", "07:00"))).state;
    s = done(s, "2025-03-10");
    s = done(s, "2025-03-12"); // did it anyway
    const r = activityInsights(s, "2025-03-10", "2025-03-13", ctxAt("2025-03-14", "08:00").nowMs);
    expect(r).toMatchObject({ completed: 2, missed: 1 }); // only the 13th is a miss; the 11th is not counted
  });
});

describe("rest days sync with the profile", () => {
  it("round-trips through the row mapping", () => {
    let s = week();
    s = ok(declareRestDay(s, { date: "2025-03-12", reason: "sick", note: "flu" }, ctxAt("2025-03-10", "07:00"))).state;
    const back = rowsToState(stateToRows(s, "00000000-0000-4000-8000-000000000001"), s);
    expect(back.profile.restDays).toEqual(s.profile.restDays);
  });

  it("a device without the field keeps its own, and junk from the cloud is dropped", () => {
    expect(
      sanitizeRestDays([
        { date: "2025-03-12", reason: "sick", note: "x", createdAt: "t" },
        { date: "2025-03-12", reason: "rest" }, // duplicate date
        { date: "not-a-date", reason: "rest" },
        { date: "2025-03-14", reason: "mystery" }, // unknown reason falls back
        null,
        "string",
      ]),
    ).toEqual([
      { date: "2025-03-12", reason: "sick", note: "x", createdAt: "t" },
      { date: "2025-03-14", reason: "rest", note: "", createdAt: "" },
    ]);
    expect(sanitizeRestDays("nope")).toEqual([]);
  });
});

void NONE;
