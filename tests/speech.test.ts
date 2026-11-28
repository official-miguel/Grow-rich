import { describe, expect, it } from "vitest";
import { normalizeSpeech } from "@/features/activities/speech";
import { parseQuickAdd } from "@/features/activities/quick-add";

const ctx = { today: "2026-11-05", nowTime: "14:10", defaultReminder: 10 }; // a Thursday
const say = (t: string) => parseQuickAdd(normalizeSpeech(t), ctx).input;

describe("speech normalisation", () => {
  it("turns spoken times into clock times", () => {
    expect(normalizeSpeech("gym at six pm")).toBe("Gym at 6pm");
    expect(normalizeSpeech("gym at six thirty p.m.")).toBe("Gym at 6:30pm");
    expect(normalizeSpeech("gym at 6 30 pm")).toBe("Gym at 6:30pm");
    expect(normalizeSpeech("gym at six oh five pm")).toBe("Gym at 6:05pm");
    expect(normalizeSpeech("lunch at twelve forty five pm")).toBe("Lunch at 12:45pm");
    expect(normalizeSpeech("meeting at 9 a.m.")).toBe("Meeting at 9am");
    expect(normalizeSpeech("call at half past six")).toBe("Call at 6:30");
    expect(normalizeSpeech("call at quarter past nine")).toBe("Call at 9:15");
    expect(normalizeSpeech("call at quarter to seven")).toBe("Call at 6:45");
    expect(normalizeSpeech("call at quarter to one")).toBe("Call at 12:45");
    expect(normalizeSpeech("standup at nine o'clock")).toBe("Standup at 9");
    expect(normalizeSpeech("dinner at seven")).toBe("Dinner at 7");
  });

  it("understands lengths and reminders", () => {
    expect(normalizeSpeech("run at 6 am for forty five minutes")).toBe("Run at 6am for 45 minutes");
    expect(normalizeSpeech("study for an hour")).toBe("Study for 1 hour");
    expect(normalizeSpeech("study for half an hour")).toBe("Study for 30 minutes");
    expect(normalizeSpeech("study for an hour and a half")).toBe("Study for 90 minutes");
    expect(normalizeSpeech("flight remind me fifteen minutes before")).toBe("Flight remind 15 minutes");
    expect(normalizeSpeech("flight remind me an hour before")).toBe("Flight remind 1 hour");
    expect(normalizeSpeech("flight set a reminder for 30 minutes before")).toBe("Flight remind 30 minutes");
    expect(normalizeSpeech("flight with no reminder")).toBe("Flight with no reminder");
  });

  it("understands priority, optional and repeats", () => {
    expect(normalizeSpeech("report high priority")).toBe("Report !high");
    expect(normalizeSpeech("report with critical priority")).toBe("Report with !critical");
    expect(normalizeSpeech("walk is not required")).toBe("Walk optional");
    expect(normalizeSpeech("gym every weekday")).toBe("Gym weekdays");
    expect(normalizeSpeech("gym every morning")).toBe("Gym daily");
    expect(normalizeSpeech("rent every month")).toBe("Rent monthly");
    expect(normalizeSpeech("church on Sundays")).toBe("Church every Sun");
    expect(normalizeSpeech("gym every Monday and Friday")).toBe("Gym every Monday and Friday");
  });

  it("drops opening phrases and punctuation, and capitalises", () => {
    expect(normalizeSpeech("Add a task called gym tomorrow.")).toBe("Gym tomorrow");
    expect(normalizeSpeech("please create an activity named read, tonight")).toBe("Read today");
    expect(normalizeSpeech("remind me to call mum tomorrow at five pm")).toBe("Call mum tomorrow at 5pm");
    expect(normalizeSpeech("   ")).toBe("");
  });

  it("leaves number words alone when they are not times", () => {
    expect(normalizeSpeech("call one client")).toBe("Call one client");
    expect(normalizeSpeech("read two chapters")).toBe("Read two chapters");
    expect(normalizeSpeech("buy five apples tomorrow")).toBe("Buy five apples tomorrow");
  });

  it("a spoken sentence becomes a complete activity once parsed", () => {
    const a = say("Add a task called gym tomorrow at six thirty p.m. for an hour every Monday and Friday, high priority, remind me fifteen minutes before.");
    expect(a).toMatchObject({ title: "Gym", startDate: "2026-11-06", startTime: "18:30", endTime: "19:30", priority: "high", reminderMinutes: 15 });
    expect(a!.recurrence).toMatchObject({ freq: "weekly", weekdays: [1, 5] });
    expect(say("call mum tomorrow at five pm")).toMatchObject({ title: "Call mum", startDate: "2026-11-06", startTime: "17:00" });
    expect(say("pay rent every month optional")).toMatchObject({ title: "Pay rent", required: false, recurrence: { freq: "monthly" } });
    expect(say("study for forty five minutes at seven pm")).toMatchObject({ title: "Study", startTime: "19:00", endTime: "19:45" });
  });
});
