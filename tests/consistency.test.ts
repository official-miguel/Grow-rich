import { describe, expect, it } from "vitest";
import { computeChainStats } from "@/features/consistency/streaks";
import { cancelOccurrence, completeOccurrence, createActivity, rescheduleOccurrence } from "@/lib/services/activity-service";
import { chainStats, evaluateDate, settleSnapshots } from "@/lib/services/consistency-service";
import { buildDemoState } from "@/lib/services/demo";
import { base, ctxAt, NONE, ok, stateIn } from "./helpers";

const mk = (over = {}) => ({ ...base, title: "Task", startDate: "2025-03-10", startTime: "09:00", endTime: "10:00" as string | null, recurrence: NONE, ...over });
const build = (items: object[], at = ctxAt("2025-03-10", "06:00")) => {
  let s = stateIn();
  for (const i of items) s = ok(createActivity(s, mk(i), at)).state;
  return s;
};

describe("daily evaluation", () => {
  it("GREEN when all required are completed", () => {
    let s = build([{ title: "A" }, { title: "B", startTime: "11:00", endTime: "12:00" }]);
    s = ok(completeOccurrence(s, s.occurrences[0].id, {}, ctxAt("2025-03-10", "09:30"))).state;
    s = ok(completeOccurrence(s, s.occurrences[1].id, {}, ctxAt("2025-03-10", "11:30"))).state;
    const e = evaluateDate(s, "2025-03-10", ctxAt("2025-03-10", "20:00").nowMs);
    expect(e.status).toBe("green");
    expect(e.completed).toBe(2);
  });
  it("RED when one required activity is missed, with an explanation", () => {
    const s = build([{ title: "Pay rent" }]);
    const e = evaluateDate(s, "2025-03-10", ctxAt("2025-03-10", "10:01").nowMs);
    expect(e.status).toBe("red");
    expect(e.missed).toBe(1);
    expect(e.reasons[0]).toContain("Pay rent");
    expect(e.reasons[0]).toContain("10:00");
  });
  it("RED when several are missed, listing each", () => {
    const s = build([{ title: "A" }, { title: "B", startTime: "09:30", endTime: "10:30" }]);
    const e = evaluateDate(s, "2025-03-10", ctxAt("2025-03-11", "08:00").nowMs);
    expect(e.status).toBe("red");
    expect(e.missed).toBe(2);
    expect(e.reasons).toHaveLength(2);
  });
  it("red beats pending", () => {
    const s = build([{ title: "A" }, { title: "B", startTime: "18:00", endTime: "19:00" }]);
    const e = evaluateDate(s, "2025-03-10", ctxAt("2025-03-10", "12:00").nowMs);
    expect(e.status).toBe("red");
    expect(e.pending).toBe(1);
  });
  it("PENDING while a required deadline is still open", () => {
    const s = build([{ title: "A" }]);
    expect(evaluateDate(s, "2025-03-10", ctxAt("2025-03-10", "09:30").nowMs).status).toBe("pending");
  });
  it("FUTURE days are never red", () => {
    const s = build([{ title: "A", startDate: "2025-03-12" }]);
    const e = evaluateDate(s, "2025-03-12", ctxAt("2025-03-10", "12:00").nowMs);
    expect(e.status).toBe("future");
  });
  it("optional misses don't redden a day; NEUTRAL when no required exist", () => {
    const s = build([{ title: "Read", required: false }]);
    const e = evaluateDate(s, "2025-03-10", ctxAt("2025-03-11", "12:00").nowMs);
    expect(e.status).toBe("neutral");
    expect(evaluateDate(s, "2025-03-08", ctxAt("2025-03-11", "12:00").nowMs).status).toBe("neutral");
  });
  it("a cancelled activity is excluded and leaves an audit event", () => {
    let s = build([{ title: "A" }]);
    s = ok(cancelOccurrence(s, s.occurrences[0].id, "occurrence", "Sick", ctxAt("2025-03-10", "07:00"))).state;
    const e = evaluateDate(s, "2025-03-10", ctxAt("2025-03-11", "12:00").nowMs);
    expect(e.status).toBe("neutral");
    expect(s.auditLogs.some((a) => a.action === "activity.cancelled" && a.detail.reason === "Sick")).toBe(true);
  });
  it("a rescheduled activity counts on its new date only", () => {
    let s = build([{ title: "A" }]);
    s = ok(rescheduleOccurrence(s, s.occurrences[0].id, { date: "2025-03-11", startTime: "09:00", endTime: "10:00" }, ctxAt("2025-03-10", "07:00"))).state;
    const now = ctxAt("2025-03-12", "08:00").nowMs;
    expect(evaluateDate(s, "2025-03-10", now).status).toBe("neutral");
    expect(evaluateDate(s, "2025-03-11", now).status).toBe("red");
    // Complete the moved one on time -> green.
    const moved = s.occurrences.find((o) => o.date === "2025-03-11")!;
    s = ok(completeOccurrence(s, moved.id, {}, ctxAt("2025-03-11", "09:30"))).state;
    expect(evaluateDate(s, "2025-03-11", now).status).toBe("green");
  });
  it("is deterministic", () => {
    const s = build([{ title: "A" }]);
    const now = ctxAt("2025-03-11", "08:00").nowMs;
    expect(evaluateDate(s, "2025-03-10", now)).toEqual(evaluateDate(s, "2025-03-10", now));
  });
  it("uses the occurrence's own timezone for the deadline (DST day)", () => {
    // 23:30 deadline in New York on the spring-forward day.
    const c = ctxAt("2025-03-09", "20:00", "America/New_York");
    let s = ok(createActivity(stateIn("America/New_York"), mk({ startDate: "2025-03-09", startTime: "23:00", endTime: "23:30" }), c)).state;
    expect(evaluateDate(s, "2025-03-09", ctxAt("2025-03-09", "23:29", "America/New_York").nowMs).status).toBe("pending");
    expect(evaluateDate(s, "2025-03-09", ctxAt("2025-03-09", "23:31", "America/New_York").nowMs).status).toBe("red");
  });
});

describe("historical integrity", () => {
  it("a missed day stays red; a correction is audited and revises the snapshot", () => {
    let s = build([{ title: "A" }]);
    const afterDay = ctxAt("2025-03-11", "08:00");
    s = settleSnapshots(s, afterDay);
    expect(s.daily["2025-03-10"].status).toBe("red");
    expect(s.daily["2025-03-10"].revision).toBe(1);
    // A normal late completion is refused: red can't be silently erased.
    expect(completeOccurrence(s, s.occurrences[0].id, {}, afterDay).ok).toBe(false);
    // Explicit audited correction.
    const r = ok(completeOccurrence(s, s.occurrences[0].id, { asCorrection: true, note: "Did it, forgot to tick" }, afterDay));
    expect(r.state.daily["2025-03-10"].status).toBe("green");
    expect(r.state.daily["2025-03-10"].revision).toBe(2);
    expect(r.state.daily["2025-03-10"].reasons[0]).toContain("correction");
    const log = r.state.auditLogs.filter((a) => a.action === "consistency.revised");
    expect(log).toHaveLength(1);
    expect(log[0].detail).toMatchObject({ from: "red", to: "green" });
    // settling again changes nothing
    expect(settleSnapshots(r.state, afterDay)).toBe(r.state);
  });
  it("does not store snapshots for pending or future days", () => {
    const s = settleSnapshots(build([{ title: "A" }, { title: "B", startDate: "2025-03-12" }]), ctxAt("2025-03-10", "09:30"));
    expect(Object.keys(s.daily)).toHaveLength(0);
  });
});

describe("streaks", () => {
  const r = (arr: string) => arr.split("").map((c, i) => ({ date: `2025-01-${String(i + 1).padStart(2, "0")}`, status: ({ g: "green", r: "red", n: "neutral", p: "pending", f: "future" } as const)[c as "g"] }));
  it("counts current and longest streaks from daily results", () => {
    const s = computeChainStats(r("gggrgg"));
    expect(s).toMatchObject({ currentStreak: 2, longestStreak: 3, greenDays: 5, redDays: 1 });
    expect(s.completionRate).toBeCloseTo(83.3, 1);
  });
  it("a red day resets the streak", () => {
    expect(computeChainStats(r("ggr")).currentStreak).toBe(0);
  });
  it("neutral days neither extend nor break a streak and aren't green", () => {
    const s = computeChainStats(r("ggnng"));
    expect(s.currentStreak).toBe(3);
    expect(s.greenDays).toBe(3);
    expect(s.neutralDays).toBe(2);
  });
  it("pending/future are ignored; no scored days gives a null rate", () => {
    expect(computeChainStats(r("ggpf")).currentStreak).toBe(2);
    expect(computeChainStats(r("nnpf")).completionRate).toBeNull();
    expect(computeChainStats([]).currentStreak).toBe(0);
  });
  it("derives stats from real records (not a counter)", () => {
    let s = build([{ title: "A", recurrence: { freq: "daily", interval: 1, weekdays: [], until: null } }]);
    const done = (d: string) => {
      const o = s.occurrences.find((x) => x.date === d)!;
      s = ok(completeOccurrence(s, o.id, {}, ctxAt(d, "09:30"))).state;
    };
    done("2025-03-10");
    done("2025-03-11"); // 03-12 missed
    done("2025-03-13");
    const st = chainStats(s, ctxAt("2025-03-14", "07:00").nowMs);
    expect(st).toMatchObject({ currentStreak: 1, longestStreak: 2, greenDays: 3, redDays: 1 });
  });
});

describe("demo workspace", () => {
  it("builds a labelled, internally consistent demo with real history", () => {
    const ctx = ctxAt("2025-06-15", "12:00");
    const s = buildDemoState({ timezone: "Africa/Nairobi", currency: "KES" }, ctx);
    expect(s.isDemo).toBe(true);
    expect(s.goals.filter((g) => g.kind === "financial").length).toBeGreaterThan(1);
    expect(s.transactions.length).toBeGreaterThan(3);
    const st = chainStats(s, ctx.nowMs);
    expect(st.greenDays).toBeGreaterThan(5);
    expect(st.redDays).toBeGreaterThan(0);
  });
});
