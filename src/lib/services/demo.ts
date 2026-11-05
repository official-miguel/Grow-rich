import { deadlineMs } from "@/features/activities/schedule";
import { addDays, localDateOf, zonedToUtc } from "@/lib/dates";
import { parseMoney } from "@/lib/currency";
import type { AppState, Priority } from "@/types";
import { emptyState, type Ctx } from "./common";
import { completeOccurrence, createActivity, ensureHorizon } from "./activity-service";
import { createFinancialGoal, recordTransaction } from "./financial-service";
import { createPersonalGoal, logProgress, toggleMilestone } from "./goal-service";
import { settleSnapshots } from "./consistency-service";

const NO_REPEAT = { freq: "none" as const, interval: 1, weekdays: [], until: null };

/**
 * Builds a clearly-labelled DEMO workspace. It lives in its own storage namespace and is never
 * merged with real data. All amounts are sample figures, not real financial records.
 */
export function buildDemoState(base: Pick<AppState["profile"], "timezone" | "currency">, ctx: Ctx): AppState {
  const tz = base.timezone;
  const realToday = localDateOf(ctx.nowMs, tz);
  const startDay = addDays(realToday, -24);
  // Create history "as of" 24 days ago so nothing is rejected as past.
  const past: Ctx = { ...ctx, nowMs: zonedToUtc(startDay, "06:00", tz) };

  let s = emptyState({ displayName: "Demo user", email: "", timezone: tz, currency: "KES" }, true);
  const must = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
    if (!r.ok) throw new Error("Demo seed failed: " + JSON.stringify((r as unknown as { error: unknown }).error));
    return r as Extract<T, { ok: true }>;
  };

  // Goals first so activities can link to them.
  const laptop = must(createFinancialGoal(s, { title: "New work laptop", description: "Demo goal — sample numbers only", targetMinor: parseMoney("180000", "KES")!, currency: "KES", deadline: addDays(realToday, 120), priority: "high", category: "Equipment", icon: "laptop" }, past));
  s = laptop.state;
  const emergency = must(createFinancialGoal(s, { title: "Emergency fund", description: "Demo goal — sample numbers only", targetMinor: parseMoney("300000", "KES")!, currency: "KES", deadline: addDays(realToday, 300), priority: "critical", category: "Safety", icon: "shield" }, past));
  s = emergency.state;
  s = must(createFinancialGoal(s, { title: "Weekend in Lamu", description: "Demo goal — sample numbers only", targetMinor: parseMoney("65000", "KES")!, currency: "KES", deadline: addDays(realToday, 200), priority: "low", category: "Travel", icon: "plane" }, past)).state;

  const reading = must(createPersonalGoal(s, { title: "Read 12 books", description: "", category: "Learning", priority: "medium", deadline: addDays(realToday, 330), measurement: "quantity", targetValue: 12, unit: "books", milestones: [], icon: "book" }, past));
  s = reading.state;
  const course = must(createPersonalGoal(s, { title: "Finish TypeScript course", description: "", category: "Skills", priority: "high", deadline: addDays(realToday, 60), measurement: "milestone", milestones: ["Basics", "Generics", "Advanced types", "Final project"], icon: "code" }, past));
  s = course.state;
  s = must(createPersonalGoal(s, { title: "Study 50 hours", description: "", category: "Skills", priority: "medium", deadline: null, measurement: "duration", targetValue: 3000, milestones: [], icon: "clock" }, past)).state;

  const act = (title: string, startTime: string, endTime: string | null, required: boolean, recurrence: typeof NO_REPEAT | { freq: "daily" | "weekly"; interval: number; weekdays: number[]; until: null }, priority: Priority, location = "", goalId: string | null = null, reminder: number | null = 10) => {
    s = must(createActivity(s, { title, description: "", startDate: startDay, startTime, endTime, location, priority, required, recurrence, goalId, reminderMinutes: reminder }, past)).state;
  };
  act("Morning routine", "06:30", "07:15", true, { freq: "daily", interval: 1, weekdays: [], until: null }, "high", "Home");
  act("Deep work block", "09:00", "11:30", true, { freq: "weekly", interval: 1, weekdays: [1, 2, 3, 4, 5], until: null }, "critical", "Office", laptop.goal.id);
  act("Read for 30 minutes", "20:30", "21:00", false, { freq: "daily", interval: 1, weekdays: [], until: null }, "low", "Home", reading.goal.id, null);
  act("Gym session", "17:30", "18:30", true, { freq: "weekly", interval: 1, weekdays: [1, 3, 5], until: null }, "medium", "Gym");
  act("Weekly review", "18:00", null, true, { freq: "weekly", interval: 1, weekdays: [0], until: null }, "medium", "Home", null, 30);

  // Back-fill occurrences, then complete most of them on time; deliberately miss a few days.
  s = ensureHorizon(s, ctx, addDays(realToday, 14));
  const missDays = new Set([addDays(realToday, -17), addDays(realToday, -9), addDays(realToday, -4)]);
  const sorted = [...s.occurrences].sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
  for (const o of sorted) {
    if (o.date > realToday || ctx.nowMs <= deadlineMs(o)) continue; // only things already due
    if (missDays.has(o.date) && o.required && o.title === "Morning routine") continue;
    if (!o.required && o.date.charCodeAt(9) % 3 === 0) continue; // some optional ones skipped (no effect on chain)
    const at: Ctx = { ...ctx, nowMs: deadlineMs(o) - 5 * 60_000 };
    const r = completeOccurrence(s, o.id, { method: "manual" }, at);
    if (r.ok) s = r.state;
  }
  s = settleSnapshots(s, ctx);

  // Sample ledger (dated in the past).
  const tx = (goalId: string, type: "contribution" | "withdrawal", amount: string, daysAgo: number, description: string) => {
    const r = recordTransaction(s, { goalId, type, amountMinor: parseMoney(amount, "KES")!, date: addDays(realToday, -daysAgo), description, idempotencyKey: null }, ctx);
    if (r.ok) s = r.state;
  };
  tx(laptop.goal.id, "contribution", "20000", 22, "Sample deposit");
  tx(laptop.goal.id, "contribution", "15000", 15, "Sample deposit");
  tx(laptop.goal.id, "contribution", "12500.50", 6, "Sample deposit");
  tx(laptop.goal.id, "withdrawal", "2500", 3, "Sample withdrawal");
  tx(emergency.goal.id, "contribution", "50000", 20, "Sample deposit");
  tx(emergency.goal.id, "contribution", "25000", 8, "Sample deposit");

  for (const [n, d] of [[1, 20], [1, 12], [1, 3]] as const) {
    const r = logProgress(s, reading.goal.id, { delta: n, note: "Sample entry", date: addDays(realToday, -d) }, ctx);
    if (r.ok) s = r.state;
  }
  for (const m of course.goal.milestones ?? []) {
    if (m.position > 1) break;
    const r = toggleMilestone(s, course.goal.id, m.id, ctx);
    if (r.ok) s = r.state;
  }
  // Keep a short audit trail of the seed itself.
  s = { ...s, auditLogs: s.auditLogs.slice(-200) };
  return s;
}
