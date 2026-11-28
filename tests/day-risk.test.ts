import { describe, expect, it } from "vitest";
import { dispatch, type DispatchDeps, type PushMessage, type SendResult } from "@/lib/push/dispatch";
import { buildDayRisk } from "@/lib/push/risk";

const item = (title: string, deadline: string, end: string | null = "18:00", streak: number | string = 14) => ({ title, start_time: "17:00", end_time: end, deadline_at: deadline, streak });
const fmt = (iso: string) => iso.slice(11, 16);

describe("day-at-risk wording", () => {
  it("lists what is still open, soonest deadline first, and names the chain that is at stake", () => {
    const r = buildDayRisk([item("Gym", "2026-11-05T18:00:00Z", "21:00"), item("Read", "2026-11-05T15:00:00Z", "18:00")], fmt)!;
    expect(r.title).toBe("2 required activities still open today");
    expect(r.body.split("\n")).toEqual(["• Read — by 15:00", "• Gym — by 18:00", "Your 14-day chain breaks if they stay open tonight."]);
  });

  it("says midnight for activities with no end time, uses singular wording, and is gentler when there is no streak", () => {
    const r = buildDayRisk([item("Journal", "2026-11-05T20:59:59Z", null, 0)], fmt)!;
    expect(r.title).toBe("1 required activity still open today");
    expect(r.body).toBe("• Journal — by midnight\nFinish it to keep today green.");
  });

  it("returns nothing when nothing is open, and caps long lists", () => {
    expect(buildDayRisk([], fmt)).toBeNull();
    const many = Array.from({ length: 8 }, (_, i) => item(`T${i}`, `2026-11-05T1${i}:00:00Z`));
    expect(buildDayRisk(many, fmt)!.body).toContain("+3 more");
  });

  it("accepts the streak as a string (Postgres bigint) and treats junk as zero", () => {
    expect(buildDayRisk([item("A", "2026-11-05T15:00:00Z", "18:00", "3")], fmt)!.body).toContain("3-day chain");
    expect(buildDayRisk([item("A", "2026-11-05T15:00:00Z", "18:00", "x")], fmt)!.body).toContain("keep today green");
  });
});

function deps(over: Partial<DispatchDeps>): DispatchDeps {
  return {
    now: () => new Date("2026-11-05T18:10:00Z"),
    dueReminders: async () => [],
    claimReminder: async () => true,
    dueDigests: async () => [],
    claimDigest: async () => true,
    digestGoals: async () => [],
    dueRisks: async () => [],
    claimRisk: async () => true,
    riskItems: async () => [],
    send: async () => "ok",
    dropToken: async () => {},
    ...over,
  };
}
const dueRow = (token: string) => ({ user_id: "u1", timezone: "Africa/Nairobi", local_day: "2026-11-05", time_format: "24h", token });

describe("day-at-risk dispatch", () => {
  it("sends one risk push per user per day to every device, and never twice", async () => {
    const sent: Array<{ token: string; msg: PushMessage }> = [];
    const claimed = new Set<string>();
    const d = deps({
      dueRisks: async () => [dueRow("t1"), dueRow("t2")],
      claimRisk: async (u, day) => (claimed.has(u + day) ? false : (claimed.add(u + day), true)),
      riskItems: async () => [item("Gym", "2026-11-05T21:00:00Z", "00:00")],
      send: async (token, msg): Promise<SendResult> => (sent.push({ token, msg }), "ok"),
    });
    expect((await dispatch(d)).risks).toEqual({ due: 1, sent: 1, failed: 0, skippedNothingOpen: 0 });
    expect(sent.map((s) => [s.token, s.msg.kind, s.msg.tag])).toEqual([["t1", "risk", "day-risk"], ["t2", "risk", "day-risk"]]);
    expect(sent[0].msg.body).toContain("Gym — by 00:00"); // 21:00Z is midnight in Nairobi
    await dispatch(d);
    expect(sent.length).toBe(2);
  });

  it("skips quietly when everything was finished between the query and the claim", async () => {
    const r = await dispatch(deps({ dueRisks: async () => [dueRow("t1")], riskItems: async () => [] }));
    expect(r.risks).toMatchObject({ due: 1, sent: 0, failed: 0, skippedNothingOpen: 1 });
  });

  it("drops dead tokens and records a failure when no device accepted it", async () => {
    const dropped: string[] = [];
    const r = await dispatch(deps({ dueRisks: async () => [dueRow("bad1")], riskItems: async () => [item("Gym", "2026-11-05T21:00:00Z")], send: async () => "invalid-token", dropToken: async (t) => void dropped.push(t) }));
    expect(r.risks.failed).toBe(1);
    expect(dropped).toEqual(["bad1"]);
  });

  it("a failure for one user is reported without stopping the run", async () => {
    const r = await dispatch(deps({ dueRisks: async () => [dueRow("t1")], claimRisk: async () => { throw new Error("db down"); } }));
    expect(r.risks.failed).toBe(1);
    expect(r.errors[0]).toMatch(/db down/);
  });
});
