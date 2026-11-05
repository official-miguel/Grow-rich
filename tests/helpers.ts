import { zonedToUtc } from "@/lib/dates";
import { emptyState, type Ctx } from "@/lib/services/common";
import type { AppState } from "@/types";

export function makeUid() {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
}

const sharedUid = makeUid();

export function ctxAt(date: string, time: string, tz = "Africa/Nairobi", uid = sharedUid): Ctx {
  return { nowMs: zonedToUtc(date, time, tz), uid };
}

export function stateIn(tz = "Africa/Nairobi"): AppState {
  return emptyState({ timezone: tz, currency: "KES" });
}

export const NONE = { freq: "none" as const, interval: 1, weekdays: [], until: null };

export function ok<T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> {
  if (!r.ok) throw new Error("expected ok: " + JSON.stringify((r as unknown as { error: unknown }).error));
  return r as Extract<T, { ok: true }>;
}

export const base = {
  description: "",
  location: "",
  priority: "medium" as const,
  required: true,
  goalId: null,
  reminderMinutes: null,
};
