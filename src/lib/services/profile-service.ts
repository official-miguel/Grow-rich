import { profileSchema } from "@/lib/validation/schemas";
import type { AppState, Profile } from "@/types";
import { audit, fail, zodFields, type Ctx, type Result } from "./common";

/** Preferences that need no validation beyond their type. */
export type SimplePrefs = Partial<Pick<Profile, "weekStart" | "dateFormat" | "timeFormat" | "theme" | "defaultWidgetSize" | "startInWidgetMode" | "showWidgetInWorkspace" | "reminders" | "goalDigest" | "dayRisk">>;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function updateSimplePrefs(state: AppState, patch: SimplePrefs): AppState {
  // Digest times must be real HH:mm values: the server schedules from them.
  if (patch.goalDigest && (!HHMM.test(patch.goalDigest.morning) || !HHMM.test(patch.goalDigest.evening))) return state;
  if (patch.dayRisk && !HHMM.test(patch.dayRisk.at)) return state;
  return { ...state, profile: { ...state.profile, ...patch } };
}

export function updateProfile(state: AppState, raw: { displayName: string; email: string; timezone: string; currency: string }, ctx: Ctx): Result<object> {
  const parsed = profileSchema.safeParse(raw);
  if (!parsed.success) return fail("VALIDATION", "Please fix the highlighted fields.", zodFields(parsed.error));
  const tzChanged = parsed.data.timezone !== state.profile.timezone;
  let next: AppState = { ...state, profile: { ...state.profile, ...parsed.data } };
  // Historical occurrences keep the timezone they were created in, so nothing moves between days.
  if (tzChanged) next = audit(next, ctx, "profile.timezone_changed", "profile", "me", { from: state.profile.timezone, to: parsed.data.timezone });
  return { ok: true, state: next };
}

/** Everything the user owns, as a portable JSON document. */
export function exportData(state: AppState, nowMs: number): string {
  return JSON.stringify(
    {
      app: "grow-rich",
      exportedAt: new Date(nowMs).toISOString(),
      formatVersion: 1,
      note: state.isDemo ? "DEMO DATA: sample records, not real financial data." : undefined,
      data: state,
    },
    null,
    2,
  );
}
