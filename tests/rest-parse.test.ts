import { describe, expect, it } from "vitest";
import { parseRestDay } from "@/features/rest-days/parse";

const ctx = { today: "2026-11-05", nowTime: "14:10", defaultReminder: 10 }; // a Thursday

describe("rest day phrases in quick add", () => {
  it("understands the common ways to say it, with a day", () => {
    expect(parseRestDay("rest day tomorrow", ctx)).toEqual({ date: "2026-11-06", reason: "rest", saidDate: true });
    expect(parseRestDay("Sick day mon", ctx)).toEqual({ date: "2026-11-09", reason: "sick", saidDate: true });
    expect(parseRestDay("travel day 2026-12-02", ctx)).toEqual({ date: "2026-12-02", reason: "travel", saidDate: true });
    expect(parseRestDay("take a rest day fri", ctx)).toMatchObject({ date: "2026-11-06", reason: "rest" });
    expect(parseRestDay("day off tomorrow", ctx)).toMatchObject({ date: "2026-11-06", reason: "rest" });
    expect(parseRestDay("holiday day next thursday", ctx)).toMatchObject({ date: "2026-11-12", reason: "other" });
    expect(parseRestDay("vacation day tomorrow", ctx)).toMatchObject({ reason: "other" });
  });

  it("means today when no day is named", () => {
    expect(parseRestDay("rest day", ctx)).toEqual({ date: "2026-11-05", reason: "rest", saidDate: false });
    expect(parseRestDay("sick day", ctx)).toMatchObject({ date: "2026-11-05", reason: "sick" });
  });

  it("does not hijack ordinary activities", () => {
    expect(parseRestDay("Rest and recover tomorrow", ctx)).toBeNull();
    expect(parseRestDay("Plan rest day schedule", ctx)).toBeNull();
    expect(parseRestDay("Gym 6pm", ctx)).toBeNull();
    expect(parseRestDay("", ctx)).toBeNull();
  });
});
