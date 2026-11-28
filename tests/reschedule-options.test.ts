import { describe, expect, it } from "vitest";
import { rescheduleOptions } from "@/features/activities/reschedule-options";
import { completeOccurrence, createActivity, rescheduleOccurrence } from "@/lib/services/activity-service";
import { base, ctxAt, NONE, ok, stateIn } from "./helpers";

// 2025-03-12 is a Wednesday.
function one(over: { start?: string; end?: string | null; date?: string } = {}) {
  const s = ok(createActivity(stateIn(), { ...base, title: "Gym", startDate: over.date ?? "2025-03-12", startTime: over.start ?? "17:00", endTime: over.end === undefined ? "18:00" : over.end, recurrence: NONE }, ctxAt("2025-03-12", "07:00"))).state;
  return { s, o: s.occurrences[0] };
}
const tz = "Africa/Nairobi";
const at = (t: string) => ctxAt("2025-03-12", t).nowMs;

describe("reschedule options", () => {
  it("offers later today, this evening, tomorrow and next week, keeping the length", () => {
    const { o } = one();
    const opts = rescheduleOptions(o, at("10:03"), tz);
    expect(opts.map((x) => x.id)).toEqual(["hour", "evening", "tomorrow", "week"]);
    expect(opts[0].input).toMatchObject({ date: "2025-03-12", startTime: "11:05", endTime: "12:05" }); // now + 60 min, rounded up to 5
    expect(opts[1].input).toMatchObject({ startTime: "19:00", endTime: "20:00" });
    expect(opts[2].input).toMatchObject({ date: "2025-03-13", startTime: "17:00", endTime: "18:00" });
    expect(opts[3]).toMatchObject({ detail: "Wed, same time", input: { date: "2025-03-19" } });
  });

  it("drops options that are not real: too late in the day, running past midnight, or the same slot", () => {
    const late = one({ start: "22:30", end: "23:30" });
    const ids = rescheduleOptions(late.o, at("22:40"), tz).map((x) => x.id);
    expect(ids).toEqual(["tomorrow", "week"]); // +1h would start at 23:45 and end after midnight; 19:00 is already past
    const evening = one({ start: "19:00", end: "20:00" });
    expect(rescheduleOptions(evening.o, at("10:00"), tz).map((x) => x.id)).not.toContain("evening"); // identical to its current slot
  });

  it("something planned for a later day only offers day-level moves", () => {
    const { o } = one({ date: "2025-03-15" });
    const opts = rescheduleOptions(o, at("10:00"), tz);
    expect(opts.map((x) => x.id)).toEqual(["tomorrow", "week"]);
    expect(opts[0].input.date).toBe("2025-03-13"); // relative to today
    expect(opts[1].input.date).toBe("2025-03-22"); // relative to its own date
  });

  it("activities without an end time keep none", () => {
    const { o } = one({ end: null });
    expect(rescheduleOptions(o, at("10:00"), tz).every((x) => x.input.endTime === null)).toBe(true);
  });

  it("every option is accepted by the real rescheduling rules", () => {
    const { s, o } = one();
    const now = ctxAt("2025-03-12", "10:03");
    for (const opt of rescheduleOptions(o, now.nowMs, tz)) {
      const r = rescheduleOccurrence(s, o.id, opt.input, now);
      expect(r.ok, opt.id).toBe(true);
    }
  });

  it("while the rules still protect history: a finished activity cannot be moved", () => {
    const { s, o } = one();
    const done = ok(completeOccurrence(s, o.id, {}, ctxAt("2025-03-12", "17:30"))).state;
    const r = rescheduleOccurrence(done, o.id, rescheduleOptions(o, at("17:31"), tz)[0].input, ctxAt("2025-03-12", "17:31"));
    expect(r.ok).toBe(false);
  });
});
