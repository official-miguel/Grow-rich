/**
 * Pure mapping between the app's AppState and database rows ("row space").
 *
 * Row space is the one representation both sides can be compared in, so the sync merge never has
 * to know about either storage format. user_id is NOT part of a row: the remote adapter adds it
 * (RLS enforces it anyway). Server-computed columns (deadline_at) are never written or compared.
 */
import { sanitizeRestDays } from "@/features/rest-days/rest";
import type { ActivitySeries, AppState, AuditLog, Completion, DailySnapshot, FinancialTransaction, Goal, Occurrence, ProgressEntry } from "@/types";

export type Row = Record<string, unknown>;

export const TABLES = ["profile", "goals", "milestones", "series", "occurrences", "completions", "transactions", "progress", "daily", "audit"] as const;
export type TableName = (typeof TABLES)[number];
export type RowSet = Record<TableName, Row[]>;

/** Primary key column of each logical table. */
export const KEY: Record<TableName, string> = {
  profile: "id",
  goals: "id",
  milestones: "id",
  series: "id",
  occurrences: "id",
  completions: "id",
  transactions: "id",
  progress: "id",
  daily: "day",
  audit: "client_id",
};

/** Ledger-like tables: rows are inserted once and never updated or deleted by the app. */
export const APPEND_ONLY: ReadonlySet<TableName> = new Set<TableName>(["transactions", "progress", "audit"]);

export const emptyRowSet = (): RowSet => Object.fromEntries(TABLES.map((t) => [t, [] as Row[]])) as unknown as RowSet;

const TS_COLS = new Set(["created_at", "updated_at", "completed_at", "done_at", "cancelled_at", "evaluated_at", "at", "last_selected_at"]);
const TIME_COLS = new Set(["start_time", "end_time"]);
const TRIM_COLS = new Set(["currency", "default_currency"]);
/** Columns that can differ between devices without being a real change. */
const NOT_HASHED = new Set(["updated_at", "deadline_at"]);

export function keyOf(table: TableName, row: Row): string {
  return String(row[KEY[table]]);
}

const ts = (v: unknown): string | null => (v == null ? null : new Date(v as string).toISOString());

/** Normalises values the database returns in a different spelling than the app writes. */
export function normalizeRow(row: Row): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) {
    if (v == null) out[k] = null;
    else if (TS_COLS.has(k)) out[k] = ts(v);
    else if (TIME_COLS.has(k)) out[k] = String(v).slice(0, 5);
    else if (TRIM_COLS.has(k)) out[k] = String(v).trim();
    else out[k] = v;
  }
  return out;
}

// ------------------------------------------------------------------ hashing

function canonical(v: unknown): string {
  if (v === undefined) return "null";
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  const o = v as Record<string, unknown>;
  return (
    "{" +
    Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => JSON.stringify(k) + ":" + canonical(o[k]))
      .join(",") +
    "}"
  );
}

/** cyrb53: small, fast, 53-bit. Only used to detect "this row changed", never for security. */
function cyrb53(str: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36) + ":" + str.length.toString(36);
}

export function hashRow(row: Row): string {
  const o: Row = {};
  for (const k of Object.keys(row)) if (!NOT_HASHED.has(k)) o[k] = normalizeValue(k, row[k]);
  return cyrb53(canonical(o));
}
function normalizeValue(k: string, v: unknown): unknown {
  if (v == null) return null;
  if (TS_COLS.has(k)) return ts(v);
  if (TIME_COLS.has(k)) return String(v).slice(0, 5);
  return v;
}

// ------------------------------------------------------------------ state -> rows

const sortBy = <T,>(arr: T[], f: (x: T) => string) => [...arr].sort((a, b) => (f(a) < f(b) ? -1 : f(a) > f(b) ? 1 : 0));

export function stateToRows(state: AppState, userId: string): RowSet {
  const p = state.profile;
  const rows = emptyRowSet();

  rows.profile = [
    {
      id: userId,
      display_name: p.displayName,
      email: p.email,
      timezone: p.timezone,
      default_currency: p.currency,
      week_start: p.weekStart,
      date_format: p.dateFormat,
      time_format: p.timeFormat,
      theme: p.theme,
      widget_size: p.defaultWidgetSize,
      reminders_enabled: p.reminders.enabled,
      default_reminder_minutes: p.reminders.defaultMinutes,
      prefs: { startInWidgetMode: p.startInWidgetMode, showWidgetInWorkspace: p.showWidgetInWorkspace, goalDigest: p.goalDigest, dayRisk: p.dayRisk, restDays: p.restDays },
    },
  ];

  rows.goals = state.goals.map((g) => {
    const fin = g.kind === "financial";
    return normalizeRow({
      id: g.id,
      kind: g.kind,
      title: g.title,
      description: g.description,
      category: g.category,
      priority: g.priority,
      deadline: g.deadline,
      status: g.status,
      icon: g.icon,
      completed_at: g.completedAt,
      last_selected_at: g.lastSelectedAt,
      currency: fin ? (g.currency ?? null) : null,
      target_minor: fin ? (g.targetMinor ?? null) : null,
      pinned: fin ? !!g.pinned : false,
      measurement: fin ? null : (g.measurement ?? null),
      target_value: fin ? null : (g.targetValue ?? null),
      unit: fin ? null : (g.unit ?? null),
      events: g.events,
      created_at: g.createdAt,
      updated_at: g.updatedAt,
    });
  });

  rows.milestones = state.goals.flatMap((g) =>
    (g.milestones ?? []).map((m) => normalizeRow({ id: m.id, goal_id: g.id, title: m.title, position: m.position, done_at: m.doneAt })),
  );

  rows.series = state.series.map((s) =>
    normalizeRow({
      id: s.id,
      title: s.title,
      description: s.description,
      location: s.location,
      priority: s.priority,
      required: s.required,
      goal_id: s.goalId,
      reminder_minutes: s.reminderMinutes,
      timezone: s.timezone,
      created_at: s.createdAt,
      updated_at: s.updatedAt,
      start_date: s.startDate,
      start_time: s.startTime,
      end_time: s.endTime,
      freq: s.recurrence.freq,
      interval_n: s.recurrence.interval,
      weekdays: s.recurrence.weekdays,
      until_date: s.recurrence.until,
    }),
  );

  rows.occurrences = state.occurrences.map((o) =>
    normalizeRow({
      id: o.id,
      activity_id: o.seriesId,
      series_id: o.seriesId,
      source_date: o.sourceDate,
      occurrence_date: o.date,
      start_time: o.startTime,
      end_time: o.endTime,
      title: o.title,
      description: o.description,
      location: o.location,
      priority: o.priority,
      required: o.required,
      goal_id: o.goalId,
      reminder_minutes: o.reminderMinutes,
      timezone: o.timezone,
      state: o.state,
      rescheduled_from_id: o.rescheduledFromId,
      rescheduled_to_id: o.rescheduledToId,
      cancelled_at: o.cancelledAt,
      cancel_reason: o.cancelReason,
      created_at: o.createdAt,
      updated_at: o.updatedAt,
    }),
  );

  rows.completions = state.completions.map((c) =>
    normalizeRow({
      id: c.id,
      occurrence_id: c.occurrenceId,
      completed_at: c.completedAt,
      method: c.method,
      note: c.note,
      is_correction: c.isCorrection,
      idempotency_key: c.idempotencyKey,
    }),
  );

  rows.transactions = state.transactions.map((t) =>
    normalizeRow({
      id: t.id,
      goal_id: t.goalId,
      type: t.type,
      amount_minor: t.amountMinor,
      tx_date: t.date,
      description: t.description,
      reverses_id: t.reversesId,
      idempotency_key: t.idempotencyKey,
      created_at: t.createdAt,
    }),
  );

  rows.progress = state.progress.map((e) =>
    normalizeRow({
      id: e.id,
      goal_id: e.goalId,
      delta: e.delta,
      entry_date: e.date,
      note: e.note,
      occurrence_id: e.occurrenceId,
      reverses_id: e.reversesId,
      idempotency_key: e.idempotencyKey,
      created_at: e.createdAt,
    }),
  );

  rows.daily = Object.values(state.daily).map((d) =>
    normalizeRow({
      day: d.date,
      status: d.status,
      required_total: d.requiredTotal,
      completed: d.completed,
      missed: d.missed,
      pending: d.pending,
      items: d.items,
      reasons: d.reasons,
      engine_version: d.engineVersion,
      revision: d.revision,
      evaluated_at: d.evaluatedAt,
    }),
  );

  rows.audit = state.auditLogs.map((l) =>
    normalizeRow({ client_id: l.id, at: l.at, action: l.action, entity: l.entity, entity_id: l.entityId, detail: l.detail }),
  );

  return rows;
}

// ------------------------------------------------------------------ rows -> state

const str = (v: unknown) => (v == null ? "" : String(v));
const strOrNull = (v: unknown) => (v == null ? null : String(v));
const num = (v: unknown) => Number(v);

/**
 * Builds an AppState from merged rows. Things that never leave the device (schema version, fired reminders,
 * demo flag, this browser's notification opt-in) are carried over from `local`.
 */
export function rowsToState(rows: RowSet, local: AppState): AppState {
  const pr = rows.profile[0];
  const lp = local.profile;
  const prefs = (pr?.prefs ?? {}) as { startInWidgetMode?: boolean; showWidgetInWorkspace?: boolean; goalDigest?: AppState["profile"]["goalDigest"]; dayRisk?: AppState["profile"]["dayRisk"]; restDays?: unknown };
  const profile = pr
    ? {
        displayName: str(pr.display_name),
        email: str(pr.email),
        timezone: str(pr.timezone),
        currency: str(pr.default_currency),
        weekStart: num(pr.week_start) as 0 | 1 | 6,
        dateFormat: pr.date_format as AppState["profile"]["dateFormat"],
        timeFormat: pr.time_format as AppState["profile"]["timeFormat"],
        theme: pr.theme as AppState["profile"]["theme"],
        defaultWidgetSize: pr.widget_size as AppState["profile"]["defaultWidgetSize"],
        startInWidgetMode: prefs.startInWidgetMode ?? lp.startInWidgetMode,
        showWidgetInWorkspace: prefs.showWidgetInWorkspace ?? lp.showWidgetInWorkspace,
        goalDigest: { ...lp.goalDigest, ...(prefs.goalDigest ?? {}) },
        dayRisk: { ...lp.dayRisk, ...(prefs.dayRisk ?? {}) },
        restDays: Array.isArray(prefs.restDays) ? sanitizeRestDays(prefs.restDays) : lp.restDays,
        reminders: { enabled: !!pr.reminders_enabled, defaultMinutes: num(pr.default_reminder_minutes), browser: lp.reminders.browser },
      }
    : lp;

  const milestonesByGoal = new Map<string, Goal["milestones"]>();
  for (const m of sortBy(rows.milestones, (r) => String(r.position).padStart(8, "0") + str(r.id))) {
    const list = milestonesByGoal.get(str(m.goal_id)) ?? [];
    list.push({ id: str(m.id), title: str(m.title), position: num(m.position), doneAt: strOrNull(m.done_at) });
    milestonesByGoal.set(str(m.goal_id), list);
  }

  const goals: Goal[] = sortBy(rows.goals, (r) => str(r.created_at) + str(r.id)).map((r) => {
    const fin = r.kind === "financial";
    const g: Goal = {
      id: str(r.id),
      kind: r.kind as Goal["kind"],
      title: str(r.title),
      description: str(r.description),
      category: str(r.category),
      priority: r.priority as Goal["priority"],
      deadline: strOrNull(r.deadline),
      status: r.status as Goal["status"],
      icon: str(r.icon),
      createdAt: str(r.created_at),
      updatedAt: str(r.updated_at),
      completedAt: strOrNull(r.completed_at),
      lastSelectedAt: strOrNull(r.last_selected_at),
      events: (Array.isArray(r.events) ? r.events : []) as Goal["events"],
    };
    if (fin) {
      g.currency = str(r.currency);
      g.targetMinor = num(r.target_minor);
      g.pinned = !!r.pinned;
    } else {
      g.measurement = r.measurement as Goal["measurement"];
      if (r.target_value != null) g.targetValue = num(r.target_value);
      if (r.unit != null) g.unit = str(r.unit);
      g.milestones = milestonesByGoal.get(g.id) ?? [];
    }
    return g;
  });

  const series: ActivitySeries[] = sortBy(rows.series, (r) => str(r.created_at) + str(r.id)).map((r) => ({
    id: str(r.id),
    title: str(r.title),
    description: str(r.description),
    startDate: str(r.start_date),
    startTime: str(r.start_time),
    endTime: strOrNull(r.end_time),
    location: str(r.location),
    priority: r.priority as ActivitySeries["priority"],
    required: !!r.required,
    recurrence: {
      freq: r.freq as ActivitySeries["recurrence"]["freq"],
      interval: num(r.interval_n),
      weekdays: ((r.weekdays as unknown[]) ?? []).map(Number),
      until: strOrNull(r.until_date),
    },
    goalId: strOrNull(r.goal_id),
    reminderMinutes: r.reminder_minutes == null ? null : num(r.reminder_minutes),
    timezone: str(r.timezone),
    createdAt: str(r.created_at),
    updatedAt: str(r.updated_at),
  }));

  const occurrences: Occurrence[] = sortBy(rows.occurrences, (r) => str(r.occurrence_date) + str(r.start_time) + str(r.id)).map((r) => ({
    id: str(r.id),
    seriesId: str(r.series_id ?? r.activity_id),
    sourceDate: strOrNull(r.source_date),
    date: str(r.occurrence_date),
    startTime: str(r.start_time),
    endTime: strOrNull(r.end_time),
    title: str(r.title),
    description: str(r.description),
    location: str(r.location),
    priority: r.priority as Occurrence["priority"],
    required: !!r.required,
    goalId: strOrNull(r.goal_id),
    reminderMinutes: r.reminder_minutes == null ? null : num(r.reminder_minutes),
    timezone: str(r.timezone),
    state: r.state as Occurrence["state"],
    rescheduledFromId: strOrNull(r.rescheduled_from_id),
    rescheduledToId: strOrNull(r.rescheduled_to_id),
    cancelledAt: strOrNull(r.cancelled_at),
    cancelReason: strOrNull(r.cancel_reason),
    createdAt: str(r.created_at),
    updatedAt: str(r.updated_at),
  }));

  const completions: Completion[] = sortBy(rows.completions, (r) => str(r.completed_at) + str(r.id)).map((r) => ({
    id: str(r.id),
    occurrenceId: str(r.occurrence_id),
    completedAt: str(r.completed_at),
    method: r.method as Completion["method"],
    note: strOrNull(r.note),
    isCorrection: !!r.is_correction,
    idempotencyKey: strOrNull(r.idempotency_key),
  }));

  const transactions: FinancialTransaction[] = sortBy(rows.transactions, (r) => str(r.created_at) + str(r.id)).map((r) => ({
    id: str(r.id),
    goalId: str(r.goal_id),
    type: r.type as FinancialTransaction["type"],
    amountMinor: num(r.amount_minor),
    date: str(r.tx_date),
    description: str(r.description),
    createdAt: str(r.created_at),
    reversesId: strOrNull(r.reverses_id),
    idempotencyKey: strOrNull(r.idempotency_key),
  }));

  const progress: ProgressEntry[] = sortBy(rows.progress, (r) => str(r.created_at) + str(r.id)).map((r) => ({
    id: str(r.id),
    goalId: str(r.goal_id),
    delta: num(r.delta),
    date: str(r.entry_date),
    note: str(r.note),
    occurrenceId: strOrNull(r.occurrence_id),
    createdAt: str(r.created_at),
    reversesId: strOrNull(r.reverses_id),
    idempotencyKey: strOrNull(r.idempotency_key),
  }));

  const daily: Record<string, DailySnapshot> = {};
  for (const r of rows.daily) {
    const day = str(r.day);
    daily[day] = {
      date: day,
      status: r.status as DailySnapshot["status"],
      requiredTotal: num(r.required_total),
      completed: num(r.completed),
      missed: num(r.missed),
      pending: num(r.pending),
      items: (Array.isArray(r.items) ? r.items : []) as DailySnapshot["items"],
      reasons: (Array.isArray(r.reasons) ? r.reasons : []) as string[],
      engineVersion: num(r.engine_version),
      revision: num(r.revision),
      evaluatedAt: str(r.evaluated_at),
    };
  }

  const auditLogs: AuditLog[] = sortBy(rows.audit, (r) => str(r.at) + str(r.client_id)).map((r) => ({
    id: str(r.client_id),
    at: str(r.at),
    action: str(r.action),
    entity: str(r.entity),
    entityId: str(r.entity_id),
    detail: (r.detail ?? {}) as Record<string, unknown>,
  }));

  return { ...local, profile, series, occurrences, completions, goals, transactions, progress, daily, auditLogs };
}
