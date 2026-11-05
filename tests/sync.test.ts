import { describe, expect, it } from "vitest";
import { SyncEngine } from "@/lib/sync/engine";
import type { PushOp } from "@/lib/sync/merge";
import type { Remote } from "@/lib/sync/remote";
import { emptyRowSet, hashRow, keyOf, KEY, rowsToState, stateToRows, TABLES, type Row, type RowSet, type TableName } from "@/lib/sync/rows";
import { completeOccurrence, createActivity, ensureHorizon, undoCompletion } from "@/lib/services/activity-service";
import { createFinancialGoal, setPinned } from "@/lib/services/financial-service";
import { buildDemoState } from "@/lib/services/demo";
import { emptyState } from "@/lib/services/common";
import type { AppState } from "@/types";
import { ctxAt, makeUid, NONE, ok, base } from "./helpers";

const U = "11111111-1111-4111-8111-111111111111";
const TZ = "Africa/Nairobi";

/** An in-memory server that enforces the same invariants the database does (FKs, one pin, one slot, one completion). */
class FakeRemote implements Remote {
  data: Record<TableName, Map<string, Row>> = Object.fromEntries(TABLES.map((t) => [t, new Map()])) as never;
  pushes: PushOp[] = [];
  offline = false;
  clock = 0;
  constructor() {
    this.data.profile.set(U, { id: U, display_name: "", email: "", timezone: "UTC", default_currency: "KES", week_start: 1, date_format: "DMY", time_format: "24h", theme: "system", widget_size: "medium", reminders_enabled: true, default_reminder_minutes: 10, prefs: {} });
  }
  async pull(): Promise<RowSet> {
    if (this.offline) throw new TypeError("Failed to fetch");
    const out = emptyRowSet();
    for (const t of TABLES) out[t] = [...this.data[t].values()].map((r) => JSON.parse(JSON.stringify(r)));
    return out;
  }
  async push(op: PushOp): Promise<void> {
    if (this.offline) throw new TypeError("Failed to fetch");
    this.pushes.push(op);
    const t = op.table;
    if (op.kind === "delete") {
      for (const k of op.keys) {
        this.data[t].delete(k);
        if (t === "series") for (const [id, o] of this.data.occurrences) if (o.series_id === k) this.data.occurrences.delete(id);
      }
      return;
    }
    for (const raw of op.rows) {
      const row: Row = JSON.parse(JSON.stringify(raw));
      const id = keyOf(t, row);
      if (op.kind === "insert" && this.data[t].has(id)) continue; // ON CONFLICT DO NOTHING
      if ("updated_at" in row || ["goals", "series", "occurrences"].includes(t)) row.updated_at = new Date(Date.UTC(2030, 0, 1, 0, 0, ++this.clock)).toISOString();
      this.check(t, row, id);
      this.data[t].set(id, row);
    }
  }
  private check(t: TableName, row: Row, id: string) {
    const has = (tb: TableName, key: unknown) => key == null || this.data[tb].has(String(key));
    if (t === "occurrences") {
      if (!has("series", row.series_id)) throw new Error("fk occurrences.series");
      if (!has("occurrences", row.rescheduled_from_id) || !has("occurrences", row.rescheduled_to_id)) throw new Error("fk occurrences.link");
      if (row.source_date != null) for (const [k, o] of this.data.occurrences) if (k !== id && o.series_id === row.series_id && o.source_date === row.source_date) throw new Error("unique occ_one_per_slot");
    }
    if (t === "completions") {
      if (!has("occurrences", row.occurrence_id)) throw new Error("fk completions.occurrence");
      for (const [k, c] of this.data.completions) if (k !== id && c.occurrence_id === row.occurrence_id) throw new Error("unique completions.occurrence_id");
    }
    if (t === "goals" && row.pinned === true) for (const [k, g] of this.data.goals) if (k !== id && g.pinned === true) throw new Error("unique goals_one_pin_per_user");
    if (["transactions", "progress", "milestones"].includes(t) && !has("goals", row.goal_id)) throw new Error(`fk ${t}.goal`);
    if (t === "series" && !has("goals", row.goal_id)) throw new Error("fk series.goal");
  }
  async wipe() {
    for (const t of TABLES) if (t !== "profile") this.data[t].clear();
  }
}

function device(remote: Remote, seed?: AppState) {
  let state = seed ?? emptyState({ timezone: TZ, currency: "KES" });
  let meta: unknown = null;
  const engine = new SyncEngine({
    userId: U,
    remote,
    getState: () => state,
    applyState: (s) => (state = s),
    storage: { load: () => meta as never, save: (m) => (meta = JSON.parse(JSON.stringify(m))) },
  });
  return {
    engine,
    get state() {
      return state;
    },
    set state(s: AppState) {
      state = s;
    },
  };
}

const rowHashes = (rs: RowSet) => Object.fromEntries(TABLES.map((t) => [t, rs[t].map((r) => keyOf(t, r) + ":" + hashRow(r)).sort()]));

describe("row mapping", () => {
  it("round-trips a full state without losing or inventing anything", () => {
    const ctx = ctxAt("2026-11-05", "10:00", TZ, makeUid());
    const s = buildDemoState({ timezone: TZ, currency: "KES" }, ctx);
    expect(s.goals.length).toBeGreaterThan(0);
    expect(s.occurrences.length).toBeGreaterThan(0);
    const rows = stateToRows(s, U);
    const back = rowsToState(rows, s);
    expect(rowHashes(stateToRows(back, U))).toEqual(rowHashes(rows));
    // And the data the user sees is identical.
    const byId = <T extends { id: string }>(a: T[]) => [...a].sort((x, y) => x.id.localeCompare(y.id));
    expect(byId(back.transactions)).toEqual(byId(s.transactions));
    expect(byId(back.occurrences)).toEqual(byId(s.occurrences));
    expect(byId(back.completions)).toEqual(byId(s.completions));
    expect(back.daily).toEqual(s.daily);
    expect(byId(back.goals).map((g) => g.title)).toEqual(byId(s.goals).map((g) => g.title));
  });

  it("normalises how the database spells times and timestamps", () => {
    const rows = stateToRows(emptyState({ timezone: TZ }), U);
    expect(rows.profile[0].id).toBe(U);
    const a = hashRow({ start_time: "09:00:00", created_at: "2026-11-05T10:00:00+00:00" });
    const b = hashRow({ start_time: "09:00", created_at: "2026-11-05T10:00:00.000Z" });
    expect(a).toBe(b);
  });
});

describe("sync engine", () => {
  it("uploads everything once, then has nothing left to send", async () => {
    const remote = new FakeRemote();
    const ctx = ctxAt("2026-11-05", "10:00", TZ, makeUid());
    const a = device(remote, buildDemoState({ timezone: TZ, currency: "KES" }, ctx));
    await a.engine.sync();
    expect(a.engine.status.phase).toBe("idle");
    expect(remote.data.goals.size).toBe(a.state.goals.length);
    expect(remote.data.transactions.size).toBe(a.state.transactions.length);
    expect(remote.data.occurrences.size).toBe(a.state.occurrences.length);
    const sent = remote.pushes.length;
    await a.engine.sync();
    expect(remote.pushes.length).toBe(sent);
    expect(a.engine.status.pending).toBe(0);
  });

  it("a second device receives the first device's data", async () => {
    const remote = new FakeRemote();
    const ctx = ctxAt("2026-11-05", "10:00", TZ, makeUid());
    const a = device(remote, buildDemoState({ timezone: TZ, currency: "KES" }, ctx));
    await a.engine.sync();
    const b = device(remote);
    await b.engine.sync();
    expect(b.state.goals.map((g) => g.id).sort()).toEqual(a.state.goals.map((g) => g.id).sort());
    expect(b.state.transactions.length).toBe(a.state.transactions.length);
    expect(b.state.profile.displayName).toBe(a.state.profile.displayName); // remote profile wins on a device with no history
  });

  it("propagates a completion, then its undo, between devices", async () => {
    const remote = new FakeRemote();
    const ctx = ctxAt("2026-11-05", "08:00", TZ, makeUid());
    const a = device(remote);
    a.state = ensureHorizon(ok(createActivity(a.state, { ...base, title: "Run", startDate: "2026-11-05", startTime: "09:00", endTime: "10:00", recurrence: NONE }, ctx)).state, ctx);
    await a.engine.sync();
    const b = device(remote);
    await b.engine.sync();
    const occ = b.state.occurrences.find((o) => o.title === "Run")!;
    expect(occ).toBeTruthy();

    const at = ctxAt("2026-11-05", "09:30", TZ, makeUid());
    b.state = ok(completeOccurrence(b.state, occ.id, { method: "manual" }, at)).state;
    await b.engine.sync();
    await a.engine.sync();
    expect(a.state.completions).toHaveLength(1);
    expect(a.state.occurrences.find((o) => o.id === occ.id)!.state).toBe("completed");

    a.state = ok(undoCompletion(a.state, occ.id, at)).state;
    await a.engine.sync();
    await b.engine.sync();
    expect(b.state.completions).toHaveLength(0);
    expect(b.state.occurrences.find((o) => o.id === occ.id)!.state).toBe("scheduled");
  });

  it("does not duplicate recurring slots that two devices generated independently", async () => {
    const remote = new FakeRemote();
    const ctx = ctxAt("2026-11-05", "08:00", TZ, makeUid());
    const a = device(remote);
    const created = ok(createActivity(a.state, { ...base, title: "Daily", startDate: "2026-11-05", startTime: "07:00", endTime: null, recurrence: { freq: "daily", interval: 1, weekdays: [], until: null } }, ctx));
    a.state = ensureHorizon(created.state, ctx);
    await a.engine.sync();

    // Device B has the series (via sync) but generates its own horizon with different ids before it pulls occurrences.
    const b = device(remote);
    const ctxB = ctxAt("2026-11-05", "08:00", TZ, makeUid());
    b.state = ensureHorizon({ ...emptyState({ timezone: TZ }), series: a.state.series }, ctxB);
    expect(b.state.occurrences.length).toBeGreaterThan(0);
    await b.engine.sync();
    await a.engine.sync();

    const slots = (s: AppState) => s.occurrences.map((o) => o.sourceDate).sort();
    expect(new Set(slots(a.state)).size).toBe(a.state.occurrences.length);
    expect(slots(b.state)).toEqual(slots(a.state));
    expect(remote.data.occurrences.size).toBe(a.state.occurrences.length);
  });

  it("keeps at most one pinned goal when two devices pin different goals", async () => {
    const remote = new FakeRemote();
    const ctx = ctxAt("2026-11-05", "08:00", TZ, makeUid());
    const a = device(remote);
    const g = (s: AppState, title: string) => ok(createFinancialGoal(s, { title, description: "", targetMinor: 100000, currency: "KES", deadline: null, priority: "medium", category: "x", icon: "target" }, ctx));
    const g1 = g(a.state, "One");
    const g2 = g(g1.state, "Two");
    a.state = g2.state;
    await a.engine.sync();
    const b = device(remote);
    await b.engine.sync();
    a.state = ok(setPinned(a.state, g1.goal.id, true, ctx)).state;
    b.state = ok(setPinned(b.state, g2.goal.id, true, ctx)).state;
    await a.engine.sync();
    await b.engine.sync();
    await a.engine.sync();
    expect([...remote.data.goals.values()].filter((r) => r.pinned === true)).toHaveLength(1);
    expect(a.state.goals.filter((x) => x.pinned)).toHaveLength(1);
    expect(b.state.goals.filter((x) => x.pinned)).toHaveLength(1);
  });

  it("queues changes while offline and sends them when the connection returns", async () => {
    const remote = new FakeRemote();
    const ctx = ctxAt("2026-11-05", "08:00", TZ, makeUid());
    const a = device(remote);
    await a.engine.sync();
    remote.offline = true;
    a.state = ok(createFinancialGoal(a.state, { title: "Offline goal", description: "", targetMinor: 5000, currency: "KES", deadline: null, priority: "low", category: "x", icon: "target" }, ctx)).state;
    await a.engine.sync();
    expect(a.engine.status.phase).toBe("offline");
    expect(a.engine.status.pending).toBeGreaterThan(0);
    expect(remote.data.goals.size).toBe(0);
    remote.offline = false;
    await a.engine.sync();
    expect(a.engine.status.phase).toBe("idle");
    expect(a.engine.status.pending).toBe(0);
    expect(remote.data.goals.size).toBe(1);
    a.engine.stop();
  });

  it("surfaces a server rejection instead of pretending it synced", async () => {
    const remote = new FakeRemote();
    const a = device(remote);
    const ctx = ctxAt("2026-11-05", "08:00", TZ, makeUid());
    a.state = ok(createFinancialGoal(a.state, { title: "X", description: "", targetMinor: 5000, currency: "KES", deadline: null, priority: "low", category: "x", icon: "target" }, ctx)).state;
    const orig = remote.push.bind(remote);
    remote.push = async () => {
      throw Object.assign(new Error("new row violates row-level security policy"), { code: "42501" });
    };
    await a.engine.sync();
    expect(a.engine.status.phase).toBe("error");
    expect(a.engine.status.error).toContain("row-level security");
    expect(a.engine.status.pending).toBeGreaterThan(0);
    remote.push = orig;
    await a.engine.sync();
    expect(a.engine.status.phase).toBe("idle");
    a.engine.stop();
  });

  it("table keys are what the remote adapter expects", () => {
    expect(KEY.audit).toBe("client_id");
    expect(KEY.daily).toBe("day");
  });
});
