/**
 * Three-way merge in row space: local rows, remote rows and `base` (the hash of each row as of the last
 * successful sync on this device). Nothing is merged by guessing:
 *
 *   only local changed  -> keep local (it will be pushed)
 *   only remote changed -> take remote
 *   both changed        -> conflict policy (newer updated_at, higher revision, …)
 *   deleted on one side -> deleted, unless the other side changed it
 */
import { APPEND_ONLY, TABLES, hashRow, keyOf, type Row, type RowSet, type TableName, emptyRowSet } from "./rows";

export type Base = Record<TableName, Record<string, string>>;
export const emptyBase = (): Base => Object.fromEntries(TABLES.map((t) => [t, {}])) as unknown as Base;

export interface MergeOptions {
  /** True until this device has completed one sync for this account. */
  firstSync: boolean;
}
export interface MergeResult {
  rows: RowSet;
  base: Base;
  /** Local rows dropped because another device already created the same recurrence slot / completion. */
  dropped: string[];
}

type Side = "l" | "r";

function resolve(table: TableName, l: Row, r: Row, remoteHasData: boolean, o: MergeOptions): Side {
  if (table === "profile") return o.firstSync && remoteHasData ? "r" : "l";
  if (table === "daily") {
    const a = Number(l.revision);
    const b = Number(r.revision);
    return b > a ? "r" : a > b ? "l" : "r";
  }
  const lu = l.updated_at as string | undefined;
  const ru = r.updated_at as string | undefined;
  if (lu && ru) return ru >= lu ? "r" : "l";
  return "l";
}

export function merge(localIn: RowSet, remote: RowSet, baseIn: Base, o: MergeOptions): MergeResult {
  const dropped: string[] = [];
  const local: RowSet = { ...localIn };
  const remoteHasData = remote.series.length > 0 || remote.goals.length > 0;

  // -- 1. Recurrence slots are generated independently on every device. A local, never-synced occurrence for a slot
  //       that already exists remotely is a duplicate: the remote one wins and local references are re-pointed.
  const remap = new Map<string, string>();
  const slot = (r: Row) => `${r.series_id}|${r.source_date}`;
  const remoteSlots = new Map<string, string>();
  for (const r of remote.occurrences) if (r.source_date != null) remoteSlots.set(slot(r), keyOf("occurrences", r));
  local.occurrences = local.occurrences.filter((r) => {
    const id = keyOf("occurrences", r);
    if (r.source_date == null || baseIn.occurrences[id] !== undefined) return true;
    const rid = remoteSlots.get(slot(r));
    if (rid && rid !== id) {
      remap.set(id, rid);
      dropped.push(`occurrence ${id}`);
      return false;
    }
    return true;
  });
  const fix = (v: unknown) => (typeof v === "string" && remap.has(v) ? remap.get(v)! : v);
  if (remap.size) {
    local.occurrences = local.occurrences.map((r) => ({ ...r, rescheduled_from_id: fix(r.rescheduled_from_id), rescheduled_to_id: fix(r.rescheduled_to_id) }));
    local.completions = local.completions.map((r) => ({ ...r, occurrence_id: fix(r.occurrence_id) }));
    local.progress = local.progress.map((r) => ({ ...r, occurrence_id: fix(r.occurrence_id) }));
  }

  // -- 2. One completion per occurrence. A never-synced local completion loses to one that already exists remotely.
  const remoteCompleted = new Set(remote.completions.map((r) => String(r.occurrence_id)));
  const remoteCompletionIds = new Set(remote.completions.map((r) => keyOf("completions", r)));
  local.completions = local.completions.filter((r) => {
    const id = keyOf("completions", r);
    if (baseIn.completions[id] !== undefined || remoteCompletionIds.has(id)) return true;
    if (remoteCompleted.has(String(r.occurrence_id))) {
      dropped.push(`completion ${id}`);
      return false;
    }
    return true;
  });

  // -- 3. Generic per-row merge
  const rows = emptyRowSet();
  const base = emptyBase();
  for (const t of TABLES) {
    const L = new Map(local[t].map((r) => [keyOf(t, r), r]));
    const R = new Map(remote[t].map((r) => [keyOf(t, r), r]));
    const B = baseIn[t];
    const ids = new Set<string>([...L.keys(), ...R.keys()]);
    for (const id of ids) {
      const l = L.get(id);
      const r = R.get(id);
      const b = B[id];
      if (l && r) {
        const hl = hashRow(l);
        const hr = hashRow(r);
        if (hl === hr) {
          rows[t].push(r);
          base[t][id] = hr;
        } else if (b !== undefined && hl === b) {
          rows[t].push(r);
          base[t][id] = hr;
        } else if (b !== undefined && hr === b) {
          rows[t].push(l);
          base[t][id] = b;
        } else if (resolve(t, l, r, remoteHasData, o) === "r") {
          rows[t].push(r);
          base[t][id] = hr;
        } else {
          rows[t].push(l);
          if (b !== undefined) base[t][id] = b;
          else base[t][id] = hr; // known to exist remotely; the local version is pushed over it
        }
      } else if (l) {
        if (b === undefined) {
          rows[t].push(l); // new locally
        } else if (hashRow(l) !== b) {
          rows[t].push(l); // deleted remotely but edited here: keep the edit
        } else {
          // deleted remotely and untouched here: delete locally too
        }
      } else if (r) {
        if (b === undefined) {
          rows[t].push(r); // new remotely
          base[t][id] = hashRow(r);
        } else {
          // known before, gone locally: our deletion. Keep the base entry so it is pushed (non-ledger tables).
          base[t][id] = b;
        }
      }
    }
  }

  // -- 4. Invariants the database enforces, repaired deterministically after a merge.
  // 4a. At most one pinned goal: keep the most recently updated, unpin the rest (they are pushed as edits).
  const pinned = rows.goals.filter((g) => g.pinned === true);
  if (pinned.length > 1) {
    const keep = [...pinned].sort((a, b) => String(b.updated_at ?? "").localeCompare(String(a.updated_at ?? "")) || keyOf("goals", a).localeCompare(keyOf("goals", b)))[0];
    rows.goals = rows.goals.map((g) => (g.pinned === true && g !== keep ? { ...g, pinned: false } : g));
  }
  // 4b. A completion pointing at an occurrence that still reads "scheduled" means the occurrence is completed.
  const doneIds = new Set(rows.completions.map((c) => String(c.occurrence_id)));
  rows.occurrences = rows.occurrences.map((occ) => (occ.state === "scheduled" && doneIds.has(keyOf("occurrences", occ)) ? { ...occ, state: "completed" } : occ));
  // 4c. Rows that reference something that no longer exists would fail the foreign key on push.
  const goalIds = new Set(rows.goals.map((g) => keyOf("goals", g)));
  const seriesIds = new Set(rows.series.map((s) => keyOf("series", s)));
  const occIds = new Set(rows.occurrences.map((x) => keyOf("occurrences", x)));
  const orphan = (table: TableName, ok: (r: Row) => boolean) => {
    rows[table] = rows[table].filter((r) => {
      if (ok(r)) return true;
      dropped.push(`${table} ${keyOf(table, r)}`);
      delete base[table][keyOf(table, r)];
      return false;
    });
  };
  orphan("milestones", (r) => goalIds.has(String(r.goal_id)));
  orphan("occurrences", (r) => seriesIds.has(String(r.series_id)));
  orphan("completions", (r) => occIds.has(String(r.occurrence_id)));
  orphan("transactions", (r) => goalIds.has(String(r.goal_id)));
  orphan("progress", (r) => goalIds.has(String(r.goal_id)));

  return { rows, base, dropped };
}

// ------------------------------------------------------------------ diff -> ordered push plan

export type PushOp =
  | { kind: "upsert"; table: TableName; rows: Row[] }
  | { kind: "insert"; table: TableName; rows: Row[] }
  | { kind: "delete"; table: TableName; keys: string[] };

export interface PushPlan {
  ops: PushOp[];
  /** Per op: [table, key, hash] entries to record in `base` once the server has accepted that op. */
  marks: Array<Array<[TableName, string, string]>>;
  count: number;
}

const byCreated = (a: Row, b: Row) => (a.reverses_id ? 1 : 0) - (b.reverses_id ? 1 : 0) || String(a.created_at ?? "").localeCompare(String(b.created_at ?? ""));

/** Pure: which rows differ from what the server is known to hold, in an order that satisfies every constraint. */
export function planPush(rows: RowSet, base: Base): PushPlan {
  const changed = (t: TableName) => rows[t].filter((r) => base[t][keyOf(t, r)] !== hashRow(r));
  const live = (t: TableName) => new Set(rows[t].map((r) => keyOf(t, r)));
  const gone = (t: TableName) => (APPEND_ONLY.has(t) ? [] : Object.keys(base[t]).filter((id) => !live(t).has(id)));

  const ops: PushOp[] = [];
  const marks: PushPlan["marks"] = [];
  const add = (op: PushOp, rowsMarked: Array<[TableName, Row]> = []) => {
    ops.push(op);
    marks.push(rowsMarked.map(([t, r]) => [t, keyOf(t, r), hashRow(r)]));
  };
  const upsert = (table: TableName, rs: Row[], markNow = true) => {
    if (rs.length) add({ kind: "upsert", table, rows: rs }, markNow ? rs.map((r) => [table, r] as [TableName, Row]) : []);
  };

  // Undo of a completion must reach the server before the occurrence is written as "scheduled" again.
  const delCompletions = gone("completions");
  if (delCompletions.length) add({ kind: "delete", table: "completions", keys: delCompletions });

  upsert("profile", changed("profile"));

  // Single pinned goal: write the unpinned versions first so the unique index is never violated mid-way.
  const goals = changed("goals");
  upsert("goals", goals.filter((g) => g.pinned !== true));
  upsert("goals", goals.filter((g) => g.pinned === true));

  upsert("milestones", changed("milestones"));
  upsert("series", changed("series"));

  // Occurrences reference each other (reschedule links): write without links, then with.
  const occ = changed("occurrences");
  if (occ.length) {
    add({ kind: "upsert", table: "occurrences", rows: occ.map((r) => ({ ...r, rescheduled_from_id: null, rescheduled_to_id: null })) });
    const linked = occ.filter((r) => r.rescheduled_from_id != null || r.rescheduled_to_id != null);
    if (linked.length) add({ kind: "upsert", table: "occurrences", rows: linked }, occ.map((r) => ["occurrences", r] as [TableName, Row]));
    else marks[marks.length - 1] = occ.map((r) => ["occurrences", keyOf("occurrences", r), hashRow(r)]);
  }

  const comps = changed("completions");
  if (comps.length) add({ kind: "insert", table: "completions", rows: comps }, comps.map((r) => ["completions", r] as [TableName, Row]));
  for (const t of ["transactions", "progress"] as const) {
    const rs = [...changed(t)].sort(byCreated);
    if (rs.length) add({ kind: "insert", table: t, rows: rs }, rs.map((r) => [t, r] as [TableName, Row]));
  }
  upsert("daily", changed("daily"));
  const audit = changed("audit");
  if (audit.length) add({ kind: "insert", table: "audit", rows: audit }, audit.map((r) => ["audit", r] as [TableName, Row]));

  // Deletions last, children before parents.
  for (const t of ["milestones", "occurrences", "series", "goals", "daily"] as const) {
    const keys = gone(t);
    if (keys.length) add({ kind: "delete", table: t, keys });
  }

  return { ops, marks, count: pendingCount(rows, base) };
}

/** Number of rows (changed or deleted) the server does not have yet. */
export function pendingCount(rows: RowSet, base: Base): number {
  let n = 0;
  for (const t of TABLES) {
    const live = new Set<string>();
    for (const r of rows[t]) {
      const k = keyOf(t, r);
      live.add(k);
      if (base[t][k] !== hashRow(r)) n++;
    }
    if (!APPEND_ONLY.has(t)) for (const k of Object.keys(base[t])) if (!live.has(k)) n++;
  }
  return n;
}
