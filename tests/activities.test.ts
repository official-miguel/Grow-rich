import { describe, expect, it } from "vitest";
import { deadlineMs, displayStatus, recurrenceDates } from "@/features/activities/schedule";
import {
  cancelOccurrence,
  completeOccurrence,
  createActivity,
  ensureHorizon,
  nextActivity,
  rescheduleOccurrence,
  undoCompletion,
  updateActivity,
} from "@/lib/services/activity-service";
import { localDateOf, zonedToUtc } from "@/lib/dates";
import { base, ctxAt, NONE, ok, stateIn } from "./helpers";

const mk = (over = {}) => ({ ...base, title: "Run", startDate: "2025-03-10", startTime: "07:00", endTime: "08:00" as string | null, recurrence: NONE, ...over });

describe("activity creation", () => {
  it("creates a one-off activity with a single occurrence", () => {
    const r = ok(createActivity(stateIn(), mk(), ctxAt("2025-03-10", "06:00")));
    expect(r.state.series).toHaveLength(1);
    expect(r.state.occurrences).toHaveLength(1);
    expect(r.state.occurrences[0]).toMatchObject({ date: "2025-03-10", startTime: "07:00", state: "scheduled", timezone: "Africa/Nairobi" });
    expect(r.state.auditLogs.some((a) => a.action === "activity.created")).toBe(true);
  });
  it("validates input (empty title, end before start, past date)", () => {
    const c = ctxAt("2025-03-10", "06:00");
    const a = createActivity(stateIn(), mk({ title: "  " }), c);
    expect(!a.ok && a.error.fields?.title).toBeTruthy();
    const b = createActivity(stateIn(), mk({ endTime: "06:00" }), c);
    expect(!b.ok && b.error.fields?.endTime).toBeTruthy();
    const d = createActivity(stateIn(), mk({ startDate: "2025-03-09" }), c);
    expect(d.ok).toBe(false);
    const e = createActivity(stateIn(), mk({ startDate: "2025-02-30" }), c);
    expect(e.ok).toBe(false);
  });
  it("refuses a slot that is already over today", () => {
    expect(createActivity(stateIn(), mk(), ctxAt("2025-03-10", "09:00")).ok).toBe(false);
  });
});

describe("recurrence generation", () => {
  it("daily, interval, weekly weekdays, monthly clamp, until", () => {
    expect(recurrenceDates("2025-03-01", { freq: "daily", interval: 1, weekdays: [], until: null }, "2025-03-01", "2025-03-05")).toHaveLength(5);
    expect(recurrenceDates("2025-03-01", { freq: "daily", interval: 3, weekdays: [], until: null }, "2025-03-01", "2025-03-10")).toEqual(["2025-03-01", "2025-03-04", "2025-03-07", "2025-03-10"]);
    // Mon, Wed, Fri in the week of 2025-03-03
    expect(recurrenceDates("2025-03-03", { freq: "weekly", interval: 1, weekdays: [1, 3, 5], until: null }, "2025-03-03", "2025-03-09")).toEqual(["2025-03-03", "2025-03-05", "2025-03-07"]);
    // Every other week
    expect(recurrenceDates("2025-03-03", { freq: "weekly", interval: 2, weekdays: [1], until: null }, "2025-03-03", "2025-03-31")).toEqual(["2025-03-03", "2025-03-17", "2025-03-31"]);
    expect(recurrenceDates("2025-01-31", { freq: "monthly", interval: 1, weekdays: [], until: null }, "2025-01-01", "2025-04-30")).toEqual(["2025-01-31", "2025-02-28", "2025-03-31", "2025-04-30"]);
    expect(recurrenceDates("2025-03-01", { freq: "daily", interval: 1, weekdays: [], until: "2025-03-03" }, "2025-03-01", "2025-03-30")).toHaveLength(3);
  });
  it("windowed generation equals the filtered full sequence", () => {
    const rule = { freq: "weekly" as const, interval: 2, weekdays: [2, 4], until: null };
    const full = recurrenceDates("2025-01-07", rule, "2025-01-07", "2025-06-30");
    const win = recurrenceDates("2025-01-07", rule, "2025-03-01", "2025-04-30");
    expect(win).toEqual(full.filter((d) => d >= "2025-03-01" && d <= "2025-04-30"));
  });
  it("never generates unbounded occurrences", () => {
    const r = recurrenceDates("2020-01-01", { freq: "daily", interval: 1, weekdays: [], until: null }, "2020-01-01", "2090-01-01");
    expect(r.length).toBeLessThanOrEqual(800);
  });
  it("materialises a bounded horizon and resumes idempotently (back-fills gaps)", () => {
    const c0 = ctxAt("2025-03-10", "06:00");
    const s0 = ok(createActivity(stateIn(), mk({ recurrence: { freq: "daily", interval: 1, weekdays: [], until: null } }), c0)).state;
    expect(s0.occurrences.length).toBe(61); // today + 60 days
    const again = ensureHorizon(s0, c0);
    expect(again.occurrences.length).toBe(61);
    // App not opened for 90 days: the missing days are generated, not skipped.
    const later = ensureHorizon(s0, ctxAt("2025-06-08", "06:00"));
    const dates = new Set(later.occurrences.map((o) => o.date));
    expect(dates.has("2025-04-20")).toBe(true);
    expect(later.occurrences.length).toBe(new Set(later.occurrences.map((o) => o.date)).size);
  });
});

describe("completion", () => {
  const setup = () => {
    const c = ctxAt("2025-03-10", "06:00");
    const r = ok(createActivity(stateIn(), mk({ recurrence: { freq: "daily", interval: 1, weekdays: [], until: null } }), c));
    return { s: r.state, occ: r.state.occurrences[0], c };
  };
  it("completes one occurrence without touching the others", () => {
    const { s, occ } = setup();
    const r = ok(completeOccurrence(s, occ.id, { method: "widget" }, ctxAt("2025-03-10", "07:30")));
    expect(r.completion).toMatchObject({ occurrenceId: occ.id, method: "widget", isCorrection: false });
    expect(r.state.occurrences.filter((o) => o.state === "completed")).toHaveLength(1);
    expect(r.state.occurrences[1].state).toBe("scheduled");
  });
  it("prevents duplicate completion records (idempotent)", () => {
    const { s, occ } = setup();
    const a = ok(completeOccurrence(s, occ.id, {}, ctxAt("2025-03-10", "07:30")));
    const b = ok(completeOccurrence(a.state, occ.id, {}, ctxAt("2025-03-10", "07:31")));
    expect(b.duplicate).toBe(true);
    expect(b.state.completions).toHaveLength(1);
    expect(b.completion.completedAt).toBe(a.completion.completedAt);
  });
  it("rejects late completion unless recorded as an audited correction with a reason", () => {
    const { s, occ } = setup();
    const late = ctxAt("2025-03-10", "09:00");
    const r = completeOccurrence(s, occ.id, {}, late);
    expect(!r.ok && r.error.code).toBe("LATE");
    expect(completeOccurrence(s, occ.id, { asCorrection: true }, late).ok).toBe(false);
    const c = ok(completeOccurrence(s, occ.id, { asCorrection: true, note: "Forgot to tick it" }, late));
    expect(c.completion.isCorrection).toBe(true);
    expect(c.completion.method).toBe("correction");
    expect(c.state.auditLogs.some((a) => a.action === "activity.completed_correction")).toBe(true);
  });
  it("can undo a completion (audited)", () => {
    const { s, occ } = setup();
    const a = ok(completeOccurrence(s, occ.id, {}, ctxAt("2025-03-10", "07:30")));
    const u = ok(undoCompletion(a.state, occ.id, ctxAt("2025-03-10", "07:40")));
    expect(u.state.completions).toHaveLength(0);
    expect(u.state.occurrences[0].state).toBe("scheduled");
    expect(u.state.auditLogs.some((x) => x.action === "activity.completion_undone")).toBe(true);
  });
});

describe("status and deadline policy", () => {
  it("is not missed just because the start time passed; the end time is the deadline", () => {
    const s = ok(createActivity(stateIn(), mk(), ctxAt("2025-03-10", "06:00"))).state;
    const o = s.occurrences[0];
    expect(displayStatus(o, false, ctxAt("2025-03-10", "06:59").nowMs)).toBe("upcoming");
    expect(displayStatus(o, false, ctxAt("2025-03-10", "07:30").nowMs)).toBe("in_progress");
    expect(displayStatus(o, false, ctxAt("2025-03-10", "08:00").nowMs)).toBe("in_progress");
    expect(displayStatus(o, false, ctxAt("2025-03-10", "08:01").nowMs)).toBe("missed");
    expect(displayStatus(o, true, ctxAt("2025-03-10", "08:01").nowMs)).toBe("completed");
  });
  it("without an end time the deadline is the end of the local day", () => {
    const s = ok(createActivity(stateIn(), mk({ endTime: null }), ctxAt("2025-03-10", "06:00"))).state;
    const o = s.occurrences[0];
    expect(displayStatus(o, false, ctxAt("2025-03-10", "23:59").nowMs)).toBe("in_progress");
    expect(displayStatus(o, false, ctxAt("2025-03-11", "00:00").nowMs)).toBe("missed");
    expect(localDateOf(deadlineMs(o), "Africa/Nairobi")).toBe("2025-03-10");
  });
  it("picks the next open activity", () => {
    let s = ok(createActivity(stateIn(), mk({ title: "A", startTime: "07:00", endTime: "08:00" }), ctxAt("2025-03-10", "06:00"))).state;
    s = ok(createActivity(s, mk({ title: "B", startTime: "12:00", endTime: "13:00" }), ctxAt("2025-03-10", "06:00"))).state;
    expect(nextActivity(s, ctxAt("2025-03-10", "07:30").nowMs)?.title).toBe("A");
    expect(nextActivity(s, ctxAt("2025-03-10", "09:00").nowMs)?.title).toBe("B");
    expect(nextActivity(s, ctxAt("2025-03-10", "14:00").nowMs)).toBeNull();
  });
});

describe("reschedule and cancel", () => {
  it("reschedule keeps the original as history and links to the new occurrence", () => {
    const c = ctxAt("2025-03-10", "06:00");
    const s = ok(createActivity(stateIn(), mk(), c)).state;
    const orig = s.occurrences[0];
    const r = ok(rescheduleOccurrence(s, orig.id, { date: "2025-03-11", startTime: "09:00", endTime: "10:00" }, c));
    const o2 = r.state.occurrences.find((o) => o.id === orig.id)!;
    expect(o2.state).toBe("rescheduled");
    expect(o2.date).toBe("2025-03-10");
    expect(o2.rescheduledToId).toBe(r.occurrence.id);
    expect(r.occurrence).toMatchObject({ date: "2025-03-11", rescheduledFromId: orig.id, state: "scheduled" });
    expect(r.state.auditLogs.some((a) => a.action === "activity.rescheduled")).toBe(true);
    // Rescheduled originals cannot be completed.
    expect(completeOccurrence(r.state, orig.id, {}, c).ok).toBe(false);
  });
  it("cannot reschedule or cancel after the deadline (history is protected)", () => {
    const s = ok(createActivity(stateIn(), mk(), ctxAt("2025-03-10", "06:00"))).state;
    const late = ctxAt("2025-03-10", "09:00");
    const id = s.occurrences[0].id;
    expect(rescheduleOccurrence(s, id, { date: "2025-03-12", startTime: "09:00", endTime: null }, late).ok).toBe(false);
    expect(cancelOccurrence(s, id, "occurrence", "", late).ok).toBe(false);
    // and cannot be moved into the past
    expect(rescheduleOccurrence(s, id, { date: "2025-03-09", startTime: "09:00", endTime: null }, ctxAt("2025-03-10", "06:00")).ok).toBe(false);
  });
  it("cancel records an auditable event; series cancel stops future generation", () => {
    const c = ctxAt("2025-03-10", "06:00");
    const s = ok(createActivity(stateIn(), mk({ recurrence: { freq: "daily", interval: 1, weekdays: [], until: null } }), c)).state;
    const target = s.occurrences[2];
    const r = ok(cancelOccurrence(s, target.id, "future", "Holiday", c));
    expect(r.cancelled).toBe(s.occurrences.length - 2);
    expect(r.state.occurrences[2]).toMatchObject({ state: "cancelled", cancelReason: "Holiday" });
    expect(r.state.occurrences[2].cancelledAt).not.toBeNull();
    expect(r.state.occurrences[1].state).toBe("scheduled");
    expect(r.state.auditLogs.filter((a) => a.action === "activity.cancelled").length).toBe(r.cancelled);
    const later = ensureHorizon(r.state, ctxAt("2025-04-01", "06:00"));
    expect(later.occurrences.filter((o) => o.state === "scheduled" && o.date >= target.date)).toHaveLength(0);
  });
});

describe("editing recurring activities", () => {
  const daily = { freq: "daily" as const, interval: 1, weekdays: [], until: null };
  it("edits only this occurrence", () => {
    const c = ctxAt("2025-03-10", "06:00");
    const s = ok(createActivity(stateIn(), mk({ recurrence: daily }), c)).state;
    const r = ok(updateActivity(s, s.occurrences[1].id, "occurrence", { title: "Easy jog" }, c));
    expect(r.state.occurrences.map((o) => o.title).filter((t) => t === "Easy jog")).toHaveLength(1);
    expect(r.state.series[0].title).toBe("Run");
  });
  it("edits this and future by splitting the series, preserving the past", () => {
    const c = ctxAt("2025-03-12", "06:00");
    const c0 = ctxAt("2025-03-10", "06:00");
    let s = ok(createActivity(stateIn(), mk({ recurrence: daily }), c0)).state;
    // Complete the first (past) occurrence on time.
    s = ok(completeOccurrence(s, s.occurrences[0].id, {}, ctxAt("2025-03-10", "07:30"))).state;
    const from = s.occurrences.find((o) => o.date === "2025-03-13")!;
    const r = ok(updateActivity(s, from.id, "future", { title: "Long run", startTime: "06:00", endTime: "07:00" }, c));
    expect(r.state.series).toHaveLength(2);
    expect(r.state.series[0].recurrence.until).toBe("2025-03-12");
    const past = r.state.occurrences.filter((o) => o.date <= "2025-03-12");
    expect(past.every((o) => o.title === "Run")).toBe(true);
    expect(r.state.occurrences.find((o) => o.date === "2025-03-10")?.state).toBe("completed");
    const future = r.state.occurrences.filter((o) => o.date >= "2025-03-13" && o.state === "scheduled");
    expect(future.every((o) => o.title === "Long run")).toBe(true);
    // no duplicate dates per live slot
    const live = r.state.occurrences.filter((o) => o.state === "scheduled").map((o) => o.date);
    expect(new Set(live).size).toBe(live.length);
  });
  it("edits the entire series but never rewrites finished occurrences", () => {
    const c0 = ctxAt("2025-03-10", "06:00");
    let s = ok(createActivity(stateIn(), mk({ recurrence: daily }), c0)).state;
    s = ok(completeOccurrence(s, s.occurrences[0].id, {}, ctxAt("2025-03-10", "07:30"))).state;
    const r = ok(updateActivity(s, s.occurrences[1].id, "series", { required: false, title: "Stretch" }, ctxAt("2025-03-11", "05:00")));
    expect(r.state.occurrences[0]).toMatchObject({ title: "Run", required: true, state: "completed" });
    expect(r.state.occurrences[1]).toMatchObject({ title: "Stretch", required: false });
  });
  it("refuses to change a past occurrence (required→optional can't erase a miss)", () => {
    const c0 = ctxAt("2025-03-10", "06:00");
    const s = ok(createActivity(stateIn(), mk(), c0)).state;
    const r = updateActivity(s, s.occurrences[0].id, "occurrence", { required: false }, ctxAt("2025-03-10", "09:00"));
    expect(!r.ok && r.error.code).toBe("LOCKED");
  });
  it("generates no occurrences twice when the recurrence rule changes", () => {
    const c0 = ctxAt("2025-03-10", "06:00");
    const s = ok(createActivity(stateIn(), mk({ recurrence: daily }), c0)).state;
    const r = ok(updateActivity(s, s.occurrences[0].id, "series", { recurrence: { freq: "weekly", interval: 1, weekdays: [1], until: null } }, c0));
    const live = r.state.occurrences.filter((o) => o.state === "scheduled");
    expect(live.every((o) => new Date(o.date + "T00:00:00Z").getUTCDay() === 1)).toBe(true);
    expect(new Set(live.map((o) => o.date)).size).toBe(live.length);
  });
});

describe("timezone integrity", () => {
  it("occurrences keep their own timezone when the profile timezone changes", () => {
    const c = ctxAt("2025-03-10", "06:00", "Africa/Nairobi");
    const s = ok(createActivity(stateIn("Africa/Nairobi"), mk({ startTime: "23:00", endTime: "23:30" }), c)).state;
    const moved = { ...s, profile: { ...s.profile, timezone: "America/Los_Angeles" } };
    const o = moved.occurrences[0];
    expect(o.date).toBe("2025-03-10");
    expect(deadlineMs(o)).toBe(zonedToUtc("2025-03-10", "23:30", "Africa/Nairobi"));
  });
});
