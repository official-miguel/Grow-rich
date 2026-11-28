import { describe, expect, it } from "vitest";
import { parseQuickAdd, suggestTemplates, templateFromSeries, type QuickAddContext } from "@/features/activities/quick-add";
import { activityInputSchema } from "@/lib/validation/schemas";
import type { ActivitySeries } from "@/types";

// 2026-11-05 is a Thursday.
const ctx: QuickAddContext = { today: "2026-11-05", nowTime: "14:10", defaultReminder: 10 };
const p = (t: string, base = {}) => parseQuickAdd(t, ctx, base);

describe("quick add: title, time and date", () => {
  it("a bare title uses sensible defaults: today, next quarter hour, required, no end time", () => {
    const r = p("Call the bank");
    expect(r.input).toMatchObject({ title: "Call the bank", startDate: "2026-11-05", startTime: "14:15", endTime: null, required: true, priority: "medium", reminderMinutes: 10, recurrence: { freq: "none" } });
  });

  it("understands 12h and 24h single times", () => {
    expect(p("Gym 6pm").input).toMatchObject({ title: "Gym", startTime: "18:00" });
    expect(p("Gym 6:30pm").input).toMatchObject({ startTime: "18:30" });
    expect(p("Gym 18:45").input).toMatchObject({ startTime: "18:45" });
    expect(p("Study 12am").input).toMatchObject({ startTime: "00:00" });
    expect(p("Lunch 12pm").input).toMatchObject({ startTime: "12:00" });
    expect(p("Standup at 9").input).toMatchObject({ title: "Standup", startTime: "09:00" });
    expect(p("Dinner at 7").input).toMatchObject({ startTime: "07:00" }); // bare hours 7-11 read as morning; say 7pm for evening
    expect(p("Dinner at 5").input).toMatchObject({ startTime: "17:00" });
  });

  it("understands ranges, including a shared am/pm and the 11-1pm case", () => {
    expect(p("Gym 6-7pm").input).toMatchObject({ startTime: "18:00", endTime: "19:00" });
    expect(p("Meeting 18:00-19:30").input).toMatchObject({ startTime: "18:00", endTime: "19:30" });
    expect(p("Class 9am to 10:30am").input).toMatchObject({ startTime: "09:00", endTime: "10:30" });
    expect(p("Lunch 11-1pm").input).toMatchObject({ startTime: "11:00", endTime: "13:00" });
  });

  it("does not mistake numbers in a title for times", () => {
    expect(p("Read 10-15 pages").input).toMatchObject({ title: "Read 10-15 pages" });
    expect(p("Pay invoice 2026-12-01").input).toMatchObject({ title: "Pay invoice", startDate: "2026-12-01" });
    expect(p("Chapter 3 summary").input).toMatchObject({ title: "Chapter 3 summary" });
  });

  it("durations need a start, and only apply when it still fits the day", () => {
    expect(p("Run 6am for 45m").input).toMatchObject({ startTime: "06:00", endTime: "06:45" });
    expect(p("Study 7pm for 2h").input).toMatchObject({ startTime: "19:00", endTime: "21:00" });
    expect(p("Study 11:30pm for 2h").input).toMatchObject({ startTime: "23:30", endTime: null });
  });

  it("understands today, tomorrow, weekdays, 'next' and ISO dates", () => {
    expect(p("Gym tomorrow 6pm").input).toMatchObject({ startDate: "2026-11-06", startTime: "18:00" });
    expect(p("Review fri").input).toMatchObject({ startDate: "2026-11-06" });
    expect(p("Review on thursday").input).toMatchObject({ startDate: "2026-11-05" }); // today is a Thursday
    expect(p("Review next thursday").input).toMatchObject({ startDate: "2026-11-12" });
    expect(p("Review mon").input).toMatchObject({ startDate: "2026-11-09" });
    expect(p("Deadline 2026-12-24 9am").input).toMatchObject({ startDate: "2026-12-24", startTime: "09:00" });
  });

  it("a later day with no time starts at 09:00, not 'now'", () => {
    expect(p("Plan week tomorrow").input).toMatchObject({ startDate: "2026-11-06", startTime: "09:00" });
  });

  it("ignores an impossible date and an empty line", () => {
    expect(p("Pay 2026-13-45").input?.title).toBe("Pay 2026-13-45");
    expect(p("   ").input).toBeNull();
    expect(p("tomorrow 6pm").input).toBeNull(); // nothing left for a title
  });
});

describe("quick add: repeat, flags", () => {
  it("understands repeats", () => {
    expect(p("Gym daily 6pm").input?.recurrence).toEqual({ freq: "daily", interval: 1, weekdays: [], until: null });
    expect(p("Gym every day 6pm").input?.recurrence.freq).toBe("daily");
    expect(p("Standup weekdays 9am").input?.recurrence).toMatchObject({ freq: "weekly", weekdays: [1, 2, 3, 4, 5] });
    expect(p("Gym every mon wed fri 6pm").input?.recurrence).toMatchObject({ freq: "weekly", weekdays: [1, 3, 5] });
    expect(p("Church every sunday 9am").input?.recurrence).toMatchObject({ freq: "weekly", weekdays: [0] });
    expect(p("Review every mon, tue and thu").input?.recurrence).toMatchObject({ weekdays: [1, 2, 4] });
    expect(p("Rent monthly").input?.recurrence.freq).toBe("monthly");
    expect(p("Call mum weekly").input?.recurrence).toMatchObject({ freq: "weekly", weekdays: [] });
  });

  it("'every mon' with no date starts on the next Monday, and today if it fits", () => {
    expect(p("Gym every mon").input?.startDate).toBe("2026-11-09");
    expect(p("Gym every thu").input?.startDate).toBe("2026-11-05");
  });

  it("understands required/optional, priority, reminder and place", () => {
    expect(p("Walk optional").input).toMatchObject({ title: "Walk", required: false });
    expect(p("Walk opt").input).toMatchObject({ required: false });
    expect(p("Submit report !critical").input).toMatchObject({ title: "Submit report", priority: "critical" });
    expect(p("Submit report !high remind 30m").input).toMatchObject({ priority: "high", reminderMinutes: 30 });
    expect(p("Flight remind 2h").input?.reminderMinutes).toBe(120);
    expect(p("Flight no reminder").input?.reminderMinutes).toBeNull();
    expect(p("Meeting 3pm @Head_Office").input).toMatchObject({ title: "Meeting", location: "Head Office" });
  });

  it("the whole thing at once, and the result passes the real schema", () => {
    const r = p("Gym 6-7pm every mon wed fri !high remind 15m @Fitness");
    expect(r.input).toMatchObject({ title: "Gym", startTime: "18:00", endTime: "19:00", priority: "high", reminderMinutes: 15, location: "Fitness", recurrence: { freq: "weekly", weekdays: [1, 3, 5] } });
    expect(r.said).toMatchObject({ time: true, end: true, recurrence: true, priority: true, reminder: true, location: true, date: false });
    expect(activityInputSchema.safeParse(r.input).success).toBe(true);
  });

  it("every example that parses produces a schema-valid activity", () => {
    for (const t of ["Gym 6pm", "Read 10-15 pages", "Study 7pm for 2h", "Pay 2026-12-01", "Call mum weekly tomorrow", "Dinner at 5 optional"]) expect(activityInputSchema.safeParse(p(t).input).success, t).toBe(true);
  });
});

describe("quick add: templates from earlier activities", () => {
  const series = (title: string, createdAt: string, over: Partial<ActivitySeries> = {}): ActivitySeries => ({
    id: title + createdAt, title, description: "", startDate: "2026-10-01", startTime: "18:00", endTime: "19:00", location: "Gym", priority: "high", required: true,
    recurrence: { freq: "weekly", interval: 1, weekdays: [1, 3], until: null }, goalId: null, reminderMinutes: 15, timezone: "UTC", createdAt, updatedAt: createdAt, ...over,
  });

  it("suggests one entry per title, newest first, matching anywhere in the title", () => {
    const list = [series("Gym", "2026-10-01"), series("gym", "2026-10-05"), series("Gym stretching", "2026-10-03"), series("Read", "2026-10-02")];
    expect(suggestTemplates(list, "gy").map((s) => s.createdAt)).toEqual(["2026-10-05", "2026-10-03"]);
    expect(suggestTemplates(list, "")).toEqual([]);
    expect(suggestTemplates(list, "zzz")).toEqual([]);
  });

  it("re-adding from a template keeps its time, length, priority, place and repeat; the line can override", () => {
    const base = templateFromSeries(series("Gym", "2026-10-01"));
    expect(p("Gym", base).input).toMatchObject({ startTime: "18:00", endTime: "19:00", priority: "high", location: "Gym", reminderMinutes: 15, recurrence: { freq: "weekly", weekdays: [1, 3] } });
    // new start keeps the template's one-hour length
    expect(p("Gym 7pm", base).input).toMatchObject({ startTime: "19:00", endTime: "20:00" });
    expect(p("Gym tomorrow !low", base).input).toMatchObject({ startDate: "2026-11-06", priority: "low", startTime: "18:00" });
    expect(p("Gym daily", base).input?.recurrence.freq).toBe("daily");
  });
});
