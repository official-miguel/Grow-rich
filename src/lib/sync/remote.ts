import type { SupabaseClient } from "@supabase/supabase-js";
import type { PushOp } from "./merge";
import { emptyRowSet, normalizeRow, type Row, type RowSet, type TableName } from "./rows";

/** Everything the sync engine needs from a backend. The Supabase adapter below is the real one; tests use an in-memory one. */
export interface Remote {
  pull(): Promise<RowSet>;
  push(op: PushOp): Promise<void>;
  /** Removes every row this user owns (account data deletion). */
  wipe(): Promise<void>;
}

const ACTIVITY_COLS = ["id", "title", "description", "location", "priority", "required", "goal_id", "reminder_minutes", "timezone", "created_at", "updated_at"];
const SERIES_COLS = ["start_date", "start_time", "end_time", "freq", "interval_n", "weekdays", "until_date"];

/** Columns the app owns, per database table. Anything else the server returns (user_id, deadline_at, bigint ids …) is ignored. */
const READ_COLS: Record<string, string[]> = {
  profiles: ["id", "display_name", "email", "timezone", "default_currency", "week_start", "date_format", "time_format", "theme", "widget_size", "reminders_enabled", "default_reminder_minutes", "prefs"],
  goals: ["id", "kind", "title", "description", "category", "priority", "deadline", "status", "icon", "completed_at", "last_selected_at", "currency", "target_minor", "pinned", "measurement", "target_value", "unit", "events", "created_at", "updated_at"],
  goal_milestones: ["id", "goal_id", "title", "position", "done_at"],
  activity_occurrences: ["id", "activity_id", "series_id", "source_date", "occurrence_date", "start_time", "end_time", "title", "description", "location", "priority", "required", "goal_id", "reminder_minutes", "timezone", "state", "rescheduled_from_id", "rescheduled_to_id", "cancelled_at", "cancel_reason", "created_at", "updated_at"],
  activity_completions: ["id", "occurrence_id", "completed_at", "method", "note", "is_correction", "idempotency_key"],
  financial_transactions: ["id", "goal_id", "type", "amount_minor", "tx_date", "description", "reverses_id", "idempotency_key", "created_at"],
  progress_entries: ["id", "goal_id", "delta", "entry_date", "note", "occurrence_id", "reverses_id", "idempotency_key", "created_at"],
  daily_consistency: ["day", "status", "required_total", "completed", "missed", "pending", "items", "reasons", "engine_version", "revision", "evaluated_at"],
};

const pick = (row: Row, cols: string[]): Row => Object.fromEntries(cols.filter((c) => c in row).map((c) => [c, row[c]]));
const PAGE = 1000;
const CHUNK = 200;
const AUDIT_LIMIT = 5000;

/** Table/conflict target for a logical table, for ops that write one database table. */
const WRITE: Record<Exclude<TableName, "series">, { table: string; conflict: string; user: boolean }> = {
  profile: { table: "profiles", conflict: "id", user: false },
  goals: { table: "goals", conflict: "id", user: true },
  milestones: { table: "goal_milestones", conflict: "id", user: true },
  occurrences: { table: "activity_occurrences", conflict: "id", user: true },
  completions: { table: "activity_completions", conflict: "id", user: true },
  transactions: { table: "financial_transactions", conflict: "id", user: true },
  progress: { table: "progress_entries", conflict: "id", user: true },
  daily: { table: "daily_consistency", conflict: "user_id,day", user: true },
  audit: { table: "audit_logs", conflict: "user_id,client_id", user: true },
};

export class SupabaseRemote implements Remote {
  constructor(
    private sb: SupabaseClient,
    private userId: string,
  ) {}

  private async fetchAll(table: string, order: string, opts: { desc?: boolean; max?: number } = {}): Promise<Row[]> {
    const out: Row[] = [];
    const max = opts.max ?? Infinity;
    for (let from = 0; out.length < max; from += PAGE) {
      const { data, error } = await this.sb
        .from(table)
        .select("*")
        .order(order, { ascending: !opts.desc })
        .range(from, from + PAGE - 1);
      if (error) throw error;
      out.push(...((data ?? []) as Row[]));
      if (!data || data.length < PAGE) break;
    }
    return out.slice(0, max);
  }

  async pull(): Promise<RowSet> {
    const rows = emptyRowSet();
    const map = (table: string, list: Row[]) => list.map((r) => normalizeRow(pick(r, READ_COLS[table])));

    const profile = await this.sb.from("profiles").select("*").eq("id", this.userId).maybeSingle();
    if (profile.error) throw profile.error;
    if (profile.data) rows.profile = map("profiles", [profile.data as Row]);

    rows.goals = map("goals", await this.fetchAll("goals", "id"));
    rows.milestones = map("goal_milestones", await this.fetchAll("goal_milestones", "id"));
    rows.occurrences = map("activity_occurrences", await this.fetchAll("activity_occurrences", "id"));
    rows.completions = map("activity_completions", await this.fetchAll("activity_completions", "id"));
    rows.transactions = map("financial_transactions", await this.fetchAll("financial_transactions", "id"));
    rows.progress = map("progress_entries", await this.fetchAll("progress_entries", "id"));
    rows.daily = map("daily_consistency", await this.fetchAll("daily_consistency", "day"));

    // The app's "series" is one activities row plus its activity_series row (same id).
    const acts = new Map((await this.fetchAll("activities", "id")).map((r) => [String(r.id), r]));
    for (const s of await this.fetchAll("activity_series", "id")) {
      const a = acts.get(String(s.activity_id));
      if (!a) continue;
      rows.series.push(normalizeRow({ ...pick(a, ACTIVITY_COLS), ...pick(s, SERIES_COLS), id: a.id }));
    }

    const audit = await this.fetchAll("audit_logs", "at", { desc: true, max: AUDIT_LIMIT });
    rows.audit = audit.map((r) => normalizeRow({ client_id: r.client_id ?? `db-${r.id}`, at: r.at, action: r.action, entity: r.entity, entity_id: r.entity_id, detail: r.detail }));
    return rows;
  }

  private withUser(rows: Row[]): Row[] {
    return rows.map((r) => ({ ...r, user_id: this.userId }));
  }

  private async write(table: string, rows: Row[], conflict: string, ignoreDuplicates: boolean) {
    for (let i = 0; i < rows.length; i += CHUNK) {
      const { error } = await this.sb.from(table).upsert(rows.slice(i, i + CHUNK), { onConflict: conflict, ignoreDuplicates });
      if (error) throw error;
    }
  }

  async push(op: PushOp): Promise<void> {
    if (op.kind === "delete") {
      const table = op.table === "series" ? "activities" : WRITE[op.table as Exclude<TableName, "series">].table;
      const col = op.table === "daily" ? "day" : op.table === "audit" ? "client_id" : "id";
      for (let i = 0; i < op.keys.length; i += CHUNK) {
        const { error } = await this.sb.from(table).delete().in(col, op.keys.slice(i, i + CHUNK));
        if (error) throw error;
      }
      return;
    }
    const ignore = op.kind === "insert";
    if (op.table === "series") {
      await this.write("activities", this.withUser(op.rows.map((r) => pick(r, ACTIVITY_COLS))), "id", false);
      await this.write("activity_series", this.withUser(op.rows.map((r) => ({ ...pick(r, SERIES_COLS), id: r.id, activity_id: r.id, created_at: r.created_at }))), "id", false);
      return;
    }
    const w = WRITE[op.table];
    const rows = op.table === "audit" ? op.rows.map((r) => ({ ...r })) : op.rows;
    await this.write(w.table, w.user ? this.withUser(rows) : rows, w.conflict, ignore);
  }

  async wipe(): Promise<void> {
    // Deleting the profile cascades to every row the user owns (the ledger triggers allow cascades only).
    const { error } = await this.sb.from("profiles").delete().eq("id", this.userId);
    if (error) throw error;
  }
}
