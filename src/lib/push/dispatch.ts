/**
 * Decides what to push right now and to whom. All I/O is injected (DispatchDeps), so the real server wires Supabase +
 * Firebase and the tests wire in-memory fakes. Delivery is at-most-once: a reminder/digest is claimed before it is sent.
 */
import { buildGoalDigest, type DigestGoalRow, type DigestSlot } from "./digest";
import { buildDayRisk, type RiskItemRow } from "./risk";

export interface PushMessage {
  /** "reminder" is suppressed by the service worker while the app is focused (the in-app toast covers it); "digest" and "risk" always show. */
  kind: "reminder" | "digest" | "risk";
  title: string;
  body: string;
  url: string;
  tag: string;
}

export interface ReminderRow {
  user_id: string;
  occurrence_id: string;
  title: string;
  location: string;
  start_at: string;
  minutes_before: number;
  timezone: string;
  time_format: "12h" | "24h";
  token: string;
}
export interface DigestDueRow {
  user_id: string;
  timezone: string;
  slot: DigestSlot;
  local_day: string;
  time_format: string;
  token: string;
}

export interface RiskDueRow {
  user_id: string;
  timezone: string;
  local_day: string;
  time_format: string;
  token: string;
}

export type SendResult = "ok" | "invalid-token" | "error";

export interface DispatchDeps {
  now(): Date;
  dueReminders(now: Date): Promise<ReminderRow[]>;
  claimReminder(occurrenceId: string, minutesBefore: number): Promise<boolean>;
  dueDigests(now: Date): Promise<DigestDueRow[]>;
  claimDigest(userId: string, localDay: string, slot: DigestSlot): Promise<boolean>;
  digestGoals(userId: string): Promise<DigestGoalRow[]>;
  dueRisks(now: Date): Promise<RiskDueRow[]>;
  claimRisk(userId: string, localDay: string): Promise<boolean>;
  riskItems(userId: string, localDay: string, now: Date): Promise<RiskItemRow[]>;
  send(token: string, msg: PushMessage): Promise<SendResult>;
  dropToken(token: string): Promise<void>;
}

export interface DispatchResult {
  reminders: { due: number; sent: number; failed: number };
  digests: { due: number; sent: number; failed: number; skippedNoGoals: number };
  risks: { due: number; sent: number; failed: number; skippedNothingOpen: number };
  droppedTokens: number;
  errors: string[];
}

/** "09:00" / "9:00 AM" for an instant, in the user's timezone. */
export function localTime(iso: string, timezone: string, format: "12h" | "24h"): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: format === "12h" ? "numeric" : "2-digit", minute: "2-digit", hour12: format === "12h" }).format(new Date(iso)).replace(/\s?(am|pm)$/i, (m) => m.toUpperCase());
}

export function reminderMessage(r: ReminderRow): PushMessage {
  const when = r.minutes_before === 0 ? "Starting now" : `Starts at ${localTime(r.start_at, r.timezone, r.time_format)}`;
  return { kind: "reminder", title: r.title, body: r.location ? `${when} · ${r.location}` : when, url: "/activities", tag: `reminder-${r.occurrence_id}` };
}

export async function dispatch(deps: DispatchDeps): Promise<DispatchResult> {
  const now = deps.now();
  const res: DispatchResult = {
    reminders: { due: 0, sent: 0, failed: 0 },
    digests: { due: 0, sent: 0, failed: 0, skippedNoGoals: 0 },
    risks: { due: 0, sent: 0, failed: 0, skippedNothingOpen: 0 },
    droppedTokens: 0,
    errors: [],
  };
  const dead = new Set<string>();

  const deliver = async (tokens: string[], msg: PushMessage): Promise<boolean> => {
    let any = false;
    for (const token of tokens) {
      if (dead.has(token)) continue;
      const r = await deps.send(token, msg);
      if (r === "ok") any = true;
      else if (r === "invalid-token") {
        dead.add(token);
        await deps.dropToken(token);
        res.droppedTokens++;
      }
    }
    return any;
  };

  // ---- activity reminders (one per occurrence, to every device of its owner)
  try {
    const rows = await deps.dueReminders(now);
    const groups = new Map<string, ReminderRow[]>();
    for (const r of rows) groups.set(`${r.occurrence_id}|${r.minutes_before}`, [...(groups.get(`${r.occurrence_id}|${r.minutes_before}`) ?? []), r]);
    res.reminders.due = groups.size;
    for (const g of groups.values()) {
      try {
        if (!(await deps.claimReminder(g[0].occurrence_id, g[0].minutes_before))) continue; // another run already took it
        (await deliver(g.map((x) => x.token), reminderMessage(g[0]))) ? res.reminders.sent++ : res.reminders.failed++;
      } catch (e) {
        res.reminders.failed++;
        res.errors.push(`reminder: ${(e as Error).message}`);
      }
    }
  } catch (e) {
    res.errors.push(`reminders: ${(e as Error).message}`);
  }

  // ---- goal digests (ONE notification per user per slot, listing every active goal)
  try {
    const rows = await deps.dueDigests(now);
    const groups = new Map<string, DigestDueRow[]>();
    for (const r of rows) groups.set(`${r.user_id}|${r.local_day}|${r.slot}`, [...(groups.get(`${r.user_id}|${r.local_day}|${r.slot}`) ?? []), r]);
    res.digests.due = groups.size;
    for (const g of groups.values()) {
      const head = g[0];
      try {
        if (!(await deps.claimDigest(head.user_id, head.local_day, head.slot))) continue;
        const digest = buildGoalDigest(await deps.digestGoals(head.user_id), { slot: head.slot, today: head.local_day });
        if (!digest) {
          res.digests.skippedNoGoals++;
          continue;
        }
        const msg: PushMessage = { kind: "digest", title: digest.title, body: digest.body, url: "/overview", tag: "goal-digest" };
        (await deliver(g.map((x) => x.token), msg)) ? res.digests.sent++ : res.digests.failed++;
      } catch (e) {
        res.digests.failed++;
        res.errors.push(`digest: ${(e as Error).message}`);
      }
    }
  } catch (e) {
    res.errors.push(`digests: ${(e as Error).message}`);
  }

  // ---- day at risk (ONE notification per user per local day, only while required activities are still open)
  try {
    const rows = await deps.dueRisks(now);
    const groups = new Map<string, RiskDueRow[]>();
    for (const r of rows) groups.set(`${r.user_id}|${r.local_day}`, [...(groups.get(`${r.user_id}|${r.local_day}`) ?? []), r]);
    res.risks.due = groups.size;
    for (const g of groups.values()) {
      const head = g[0];
      try {
        if (!(await deps.claimRisk(head.user_id, head.local_day))) continue;
        const fmt = (iso: string) => localTime(iso, head.timezone, head.time_format === "12h" ? "12h" : "24h");
        const risk = buildDayRisk(await deps.riskItems(head.user_id, head.local_day, now), fmt);
        if (!risk) {
          res.risks.skippedNothingOpen++; // finished between the query and the claim: nothing to warn about
          continue;
        }
        const msg: PushMessage = { kind: "risk", title: risk.title, body: risk.body, url: "/overview", tag: "day-risk" };
        (await deliver(g.map((x) => x.token), msg)) ? res.risks.sent++ : res.risks.failed++;
      } catch (e) {
        res.risks.failed++;
        res.errors.push(`risk: ${(e as Error).message}`);
      }
    }
  } catch (e) {
    res.errors.push(`risks: ${(e as Error).message}`);
  }

  return res;
}
