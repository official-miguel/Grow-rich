import { browserTimezone } from "@/lib/dates";
import type { AppState, AuditLog, Profile } from "@/types";

export type ErrorCode =
  | "VALIDATION"
  | "NOT_FOUND"
  | "LOCKED"
  | "LATE"
  | "INVALID_STATE"
  | "CONFLICT"
  | "LIMIT";

export interface ServiceError {
  code: ErrorCode;
  message: string;
  fields?: Record<string, string>;
}

export type Result<T> = ({ ok: true; state: AppState } & T) | { ok: false; error: ServiceError };

export interface Ctx {
  nowMs: number;
  /** Injectable id generator (deterministic in tests). */
  uid: () => string;
}

export function systemCtx(): Ctx {
  return { nowMs: Date.now(), uid: () => crypto.randomUUID() };
}

export const SCHEMA_VERSION = 1;

export function defaultProfile(): Profile {
  return {
    displayName: "",
    email: "",
    timezone: browserTimezone(),
    currency: "KES",
    weekStart: 1,
    dateFormat: "DMY",
    timeFormat: "24h",
    theme: "light",
    defaultWidgetSize: "medium",
    startInWidgetMode: false,
    showWidgetInWorkspace: false,
    reminders: { enabled: true, defaultMinutes: 10, browser: false },
    goalDigest: { enabled: true, morning: "08:00", evening: "20:00" },
    dayRisk: { enabled: true, at: "21:00" },
    restDays: [],
  };
}

export function emptyState(profile: Partial<Profile> = {}, isDemo = false): AppState {
  return {
    schemaVersion: SCHEMA_VERSION,
    profile: { ...defaultProfile(), ...profile },
    series: [],
    occurrences: [],
    completions: [],
    goals: [],
    transactions: [],
    progress: [],
    daily: {},
    auditLogs: [],
    firedReminders: [],
    isDemo,
  };
}

export const fail = (code: ErrorCode, message: string, fields?: Record<string, string>): { ok: false; error: ServiceError } => ({
  ok: false,
  error: { code, message, fields },
});

export function zodFields(err: import("zod").ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of err.issues) {
    const k = i.path.join(".") || "_";
    if (!out[k]) out[k] = i.message;
  }
  return out;
}

export function audit(state: AppState, ctx: Ctx, action: string, entity: string, entityId: string, detail: Record<string, unknown> = {}): AppState {
  const log: AuditLog = { id: ctx.uid(), at: new Date(ctx.nowMs).toISOString(), action, entity, entityId, detail };
  // Keep the log bounded; oldest entries roll off.
  const logs = [...state.auditLogs, log];
  return { ...state, auditLogs: logs.length > 5000 ? logs.slice(logs.length - 5000) : logs };
}

export const iso = (ctx: Ctx) => new Date(ctx.nowMs).toISOString();
