import { describe, expect, it } from "vitest";
import { buildGoalDigest, dueText, goalPercent, orderGoals, type DigestGoalRow } from "@/lib/push/digest";
import { dispatch, localTime, reminderMessage, type DispatchDeps, type DigestDueRow, type PushMessage, type ReminderRow, type SendResult } from "@/lib/push/dispatch";

const g = (o: Partial<DigestGoalRow>): DigestGoalRow => ({
  id: o.title ?? "g",
  kind: "personal",
  title: "Goal",
  priority: "medium",
  deadline: null,
  currency: null,
  target_minor: null,
  measurement: "completion",
  target_value: null,
  unit: null,
  progress: 0,
  milestones_total: 0,
  milestones_done: 0,
  ...o,
});

describe("goals digest", () => {
  it("lists every goal from most serious to least, then by nearest deadline", () => {
    const rows = [
      g({ title: "Low one", priority: "low" }),
      g({ title: "High later", priority: "high", deadline: "2026-12-30" }),
      g({ title: "Critical", priority: "critical", deadline: "2027-03-01" }),
      g({ title: "High sooner", priority: "high", deadline: "2026-11-20" }),
      g({ title: "Medium", priority: "medium" }),
      g({ title: "High no date", priority: "high" }),
    ];
    expect(orderGoals(rows).map((r) => r.title)).toEqual(["Critical", "High sooner", "High later", "High no date", "Medium", "Low one"]);
  });

  it("builds ONE notification with all goals, severity first, with progress and due dates", () => {
    const d = buildGoalDigest(
      [
        g({ title: "Read 12 books", priority: "low", measurement: "quantity", target_value: 12, progress: 3 }),
        g({ title: "Emergency fund", kind: "financial", priority: "critical", currency: "KES", target_minor: 30000000, progress: 13500000, deadline: "2026-11-25", measurement: null }),
        g({ title: "TypeScript course", priority: "high", measurement: "milestone", milestones_total: 4, milestones_done: 1, deadline: "2026-11-06" }),
      ],
      { slot: "morning", today: "2026-11-05" },
    )!;
    expect(d.title).toBe("Good morning · 3 active goals");
    expect(d.body.split("\n")).toEqual([
      "Critical · Emergency fund — 45% · due in 20 days",
      "High · TypeScript course — 25% · due tomorrow",
      "Low · Read 12 books — 25%",
    ]);
    expect(d.count).toBe(3);
  });

  it("uses an evening title, singular wording, and says nothing when there are no goals", () => {
    expect(buildGoalDigest([g({ title: "Only" })], { slot: "evening", today: "2026-11-05" })!.title).toBe("Evening check-in · 1 active goal");
    expect(buildGoalDigest([], { slot: "morning", today: "2026-11-05" })).toBeNull();
  });

  it("keeps the notification readable with many goals", () => {
    const rows = Array.from({ length: 14 }, (_, i) => g({ title: `G${i}`, priority: i < 2 ? "critical" : "low" }));
    const lines = buildGoalDigest(rows, { slot: "morning", today: "2026-11-05" })!.body.split("\n");
    expect(lines).toHaveLength(11);
    expect(lines[10]).toBe("+4 more in Grow Rich");
    expect(lines[0].startsWith("Critical")).toBe(true);
  });

  it("computes progress exactly like the app and describes deadlines", () => {
    expect(goalPercent(g({ kind: "financial", target_minor: 1000, progress: 999 }))).toBe(99);
    expect(goalPercent(g({ kind: "financial", target_minor: 1000, progress: 5000 }))).toBe(100);
    expect(goalPercent(g({ kind: "financial", target_minor: 1000, progress: -50 }))).toBe(0);
    expect(goalPercent(g({ kind: "financial", target_minor: "9000000000000000", progress: "4500000000000000" }))).toBe(50);
    expect(goalPercent(g({ measurement: "completion", progress: 1 }))).toBe(100);
    expect(goalPercent(g({ measurement: "duration", target_value: 3000, progress: 1500 }))).toBe(50);
    expect(dueText("2026-11-05", "2026-11-05")).toBe("due today");
    expect(dueText("2026-11-04", "2026-11-05")).toBe("overdue by 1 day");
    expect(dueText("2026-11-01", "2026-11-05")).toBe("overdue by 4 days");
    expect(dueText(null, "2026-11-05")).toBeNull();
  });
});

describe("reminder wording", () => {
  const r: ReminderRow = { user_id: "u", occurrence_id: "o", title: "Run", location: "Park", start_at: "2026-11-05T06:30:00Z", minutes_before: 10, timezone: "Africa/Nairobi", time_format: "24h", token: "t" };
  it("shows the start time in the user's timezone and format", () => {
    expect(localTime("2026-11-05T06:30:00Z", "Africa/Nairobi", "24h")).toBe("09:30");
    expect(localTime("2026-11-05T06:30:00Z", "Africa/Nairobi", "12h")).toBe("9:30 AM");
    expect(reminderMessage(r).body).toBe("Starts at 09:30 · Park");
    expect(reminderMessage({ ...r, minutes_before: 0, location: "" }).body).toBe("Starting now");
  });
});

describe("dispatch", () => {
  function setup(over: Partial<DispatchDeps> = {}) {
    const sent: Array<{ token: string; msg: PushMessage }> = [];
    const claimedR = new Set<string>();
    const claimedD = new Set<string>();
    const dropped: string[] = [];
    const deps: DispatchDeps = {
      now: () => new Date("2026-11-05T05:00:00Z"),
      dueReminders: async () => [],
      claimReminder: async (o, m) => (claimedR.has(o + m) ? false : (claimedR.add(o + m), true)),
      dueDigests: async () => [],
      claimDigest: async (u, d, s) => (claimedD.has(u + d + s) ? false : (claimedD.add(u + d + s), true)),
      digestGoals: async () => [g({ title: "A", priority: "high" }), g({ title: "B", priority: "critical" })],
      dueRisks: async () => [],
      claimRisk: async () => true,
      riskItems: async () => [],
      send: async (token, msg): Promise<SendResult> => (sent.push({ token, msg }), token.startsWith("bad") ? "invalid-token" : "ok"),
      dropToken: async (t) => void dropped.push(t),
      ...over,
    };
    return { deps, sent, dropped };
  }
  const digestRow = (token: string, slot: "morning" | "evening" = "morning"): DigestDueRow => ({ user_id: "u1", timezone: "Africa/Nairobi", slot, local_day: "2026-11-05", time_format: "24h", token });

  it("sends ONE digest per user per slot, to every device of that user", async () => {
    const { deps, sent } = setup({ dueDigests: async () => [digestRow("t1"), digestRow("t2")] });
    const res = await dispatch(deps);
    expect(res.digests).toMatchObject({ due: 1, sent: 1 });
    expect(sent.map((s) => s.token)).toEqual(["t1", "t2"]);
    expect(sent[0].msg.kind).toBe("digest");
    expect(sent[0].msg.body.split("\n")[0]).toBe("Critical · B — 0%");
    expect(sent[0].msg.tag).toBe("goal-digest");
  });

  it("never sends the same digest twice (claim is atomic)", async () => {
    const { deps, sent } = setup({ dueDigests: async () => [digestRow("t1")] });
    await dispatch(deps);
    await dispatch(deps);
    expect(sent).toHaveLength(1);
  });

  it("morning and evening are separate digests", async () => {
    const { deps, sent } = setup({ dueDigests: async () => [digestRow("t1", "morning"), digestRow("t1", "evening")] });
    await dispatch(deps);
    expect(sent.map((s) => s.msg.title.split(" · ")[0])).toEqual(["Good morning", "Evening check-in"]);
  });

  it("sends nothing when the user has no active goals", async () => {
    const { deps, sent } = setup({ dueDigests: async () => [digestRow("t1")], digestGoals: async () => [] });
    const res = await dispatch(deps);
    expect(sent).toHaveLength(0);
    expect(res.digests.skippedNoGoals).toBe(1);
  });

  it("drops device tokens that Firebase says are dead and keeps going", async () => {
    const { deps, sent, dropped } = setup({ dueDigests: async () => [digestRow("bad1"), digestRow("good")] });
    const res = await dispatch(deps);
    expect(dropped).toEqual(["bad1"]);
    expect(res.droppedTokens).toBe(1);
    expect(sent.map((s) => s.token)).toEqual(["bad1", "good"]);
    expect(res.digests.sent).toBe(1);
  });

  it("sends each activity reminder once, and a failure in one does not stop the others", async () => {
    const base: ReminderRow = { user_id: "u1", occurrence_id: "o1", title: "Run", location: "", start_at: "2026-11-05T06:30:00Z", minutes_before: 10, timezone: "Africa/Nairobi", time_format: "24h", token: "t1" };
    const rows = [base, { ...base, token: "t2" }, { ...base, occurrence_id: "o2", title: "Read" }];
    const { deps, sent } = setup({
      dueReminders: async () => rows,
      claimReminder: async (o) => {
        if (o === "o1") throw new Error("db hiccup");
        return true;
      },
    });
    const res = await dispatch(deps);
    expect(res.reminders).toMatchObject({ due: 2, sent: 1, failed: 1 });
    expect(sent.map((s) => s.msg.title)).toEqual(["Read"]);
    expect(res.errors[0]).toContain("db hiccup");
  });

  it("a total failure to read reminders is reported, and digests still go out", async () => {
    const { deps, sent } = setup({
      dueReminders: async () => {
        throw new Error("rpc down");
      },
      dueDigests: async () => [digestRow("t1")],
    });
    const res = await dispatch(deps);
    expect(res.errors).toEqual(["reminders: rpc down"]);
    expect(sent).toHaveLength(1);
  });
});
