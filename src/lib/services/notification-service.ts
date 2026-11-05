import { deadlineMs, startMs } from "@/features/activities/schedule";
import type { AppState, Occurrence } from "@/types";

export interface DueReminder {
  key: string;
  occurrence: Occurrence;
  fireAtMs: number;
}

/**
 * Reminders that should fire now: open occurrences whose (start − lead time) has passed,
 * that haven't already fired, and whose deadline hasn't passed. Deterministic and pure.
 */
export function dueReminders(state: AppState, nowMs: number): DueReminder[] {
  if (!state.profile.reminders.enabled) return [];
  const done = new Set(state.completions.map((c) => c.occurrenceId));
  const fired = new Set(state.firedReminders);
  const out: DueReminder[] = [];
  for (const o of state.occurrences) {
    if (o.state !== "scheduled" || done.has(o.id) || o.reminderMinutes == null) continue;
    const key = `${o.id}:${o.reminderMinutes}`;
    if (fired.has(key)) continue;
    const fireAt = startMs(o) - o.reminderMinutes * 60_000;
    if (fireAt <= nowMs && nowMs <= deadlineMs(o)) out.push({ key, occurrence: o, fireAtMs: fireAt });
  }
  return out.sort((a, b) => a.fireAtMs - b.fireAtMs);
}

export function markFired(state: AppState, keys: string[]): AppState {
  if (!keys.length) return state;
  const merged = Array.from(new Set([...state.firedReminders, ...keys]));
  // Bound growth: keep the most recent 2000 keys.
  return { ...state, firedReminders: merged.length > 2000 ? merged.slice(merged.length - 2000) : merged };
}

export type BrowserPermission = "granted" | "denied" | "default" | "unsupported";

export function notificationPermission(): BrowserPermission {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission as BrowserPermission;
}

export async function requestNotificationPermission(): Promise<BrowserPermission> {
  if (notificationPermission() === "unsupported") return "unsupported";
  return (await Notification.requestPermission()) as BrowserPermission;
}

/**
 * Shows a system notification only when permission has been granted. Returns whether one was shown.
 * Note: browser notifications only fire while the app is open (no push server is configured).
 */
export function showBrowserNotification(title: string, body: string): boolean {
  if (notificationPermission() !== "granted") return false;
  try {
    new Notification(title, { body, tag: title + body, icon: "/icon.svg" });
    return true;
  } catch {
    return false;
  }
}
