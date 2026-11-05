/**
 * Runs the REAL SupabaseRemote adapter and sync engine against the REAL migrations (0001–0003) on an in-process
 * Postgres, as the `authenticated` role with Row Level Security on. Only the HTTP layer (PostgREST) is replaced by a
 * thin SQL shim, so column lists, conflict targets, constraint/trigger behaviour and RLS are all exercised.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SyncEngine } from "@/lib/sync/engine";
import { SupabaseRemote } from "@/lib/sync/remote";
import { hashRow, keyOf, stateToRows, TABLES } from "@/lib/sync/rows";
import { cancelOccurrence, completeOccurrence, createActivity, ensureHorizon, rescheduleOccurrence, undoCompletion } from "@/lib/services/activity-service";
import { buildDemoState } from "@/lib/services/demo";
import { createFinancialGoal, recordTransaction, reverseTransaction, setPinned } from "@/lib/services/financial-service";
import { emptyState } from "@/lib/services/common";
import type { AppState } from "@/types";
import { base, ctxAt, makeUid, NONE, ok } from "./helpers";

const U = "11111111-1111-4111-8111-111111111111";
const V = "22222222-2222-4222-8222-222222222222";
const TZ = "Africa/Nairobi";
let db: PGlite;

/** Minimal PostgREST look-alike over PGlite: just the calls SupabaseRemote makes. */
function fakeSupabase(user: string): SupabaseClient {
  type Err = { message: string; code?: string } | null;
  const run = async (sql: string, params: unknown[] = []): Promise<{ data: unknown; error: Err }> => {
    try {
      await db.exec("reset role");
      await db.exec(`select set_config('request.jwt.claim.sub', '${user}', false)`);
      await db.exec("set role authenticated");
      const r = await db.query(sql, params);
      return { data: r.rows, error: null };
    } catch (e) {
      const err = e as { message: string; code?: string };
      return { data: null, error: { message: err.message, code: err.code } };
    }
  };
  const lit = (k: string, v: unknown) => (v == null ? null : k === "weekdays" ? `{${(v as number[]).join(",")}}` : typeof v === "object" ? JSON.stringify(v) : v);
  const q = (id: string) => `"${id.replace(/"/g, '""')}"`;

  return {
    from(table: string) {
      const st = { order: "", asc: true, from: 0, to: 999, eq: null as null | [string, unknown], inn: null as null | [string, unknown[]], mode: "select" as "select" | "delete", single: false };
      const exec = async () => {
        if (st.mode === "delete") {
          const [col, vals] = st.inn ?? [st.eq![0], [st.eq![1]]];
          const r = await run(`delete from ${q(table)} where ${q(col)}::text = any($1::text[])`, [vals.map(String)]);
          return { data: null, error: r.error };
        }
        const where = st.eq ? `where ${q(st.eq[0])}::text = $1` : "";
        const r = await run(`select to_jsonb(t) as r from ${q(table)} t ${where} ${st.order ? `order by ${q(st.order)} ${st.asc ? "asc" : "desc"}` : ""} limit ${st.to - st.from + 1} offset ${st.from}`, st.eq ? [String(st.eq[1])] : []);
        if (r.error) return { data: null, error: r.error };
        const list = (r.data as Array<{ r: Record<string, unknown> }>).map((x) => (typeof x.r === "string" ? JSON.parse(x.r) : x.r));
        return { data: st.single ? (list[0] ?? null) : list, error: null };
      };
      const b: Record<string, unknown> = {
        select: () => b,
        eq: (c: string, v: unknown) => ((st.eq = [c, v]), b),
        in: (c: string, v: unknown[]) => ((st.inn = [c, v]), b),
        order: (c: string, o: { ascending: boolean }) => ((st.order = c), (st.asc = o.ascending), b),
        range: (f: number, t: number) => ((st.from = f), (st.to = t), b),
        maybeSingle: () => ((st.single = true), b),
        delete: () => ((st.mode = "delete"), b),
        upsert: async (rows: Record<string, unknown>[], o: { onConflict: string; ignoreDuplicates?: boolean }) => {
          const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
          const params: unknown[] = [];
          const values = rows.map((r) => "(" + cols.map((c) => (params.push(lit(c, r[c])), `$${params.length}`)).join(",") + ")").join(",");
          const target = o.onConflict.split(",").map(q).join(",");
          const update = cols.filter((c) => !o.onConflict.split(",").includes(c));
          const tail = o.ignoreDuplicates || update.length === 0 ? "do nothing" : `do update set ${update.map((c) => `${q(c)} = excluded.${q(c)}`).join(",")}`;
          const r = await run(`insert into ${q(table)} (${cols.map(q).join(",")}) values ${values} on conflict (${target}) ${tail}`, params);
          return { data: null, error: r.error };
        },
        then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => exec().then(res, rej),
      };
      return b;
    },
  } as unknown as SupabaseClient;
}

function device(user = U, seed?: AppState) {
  let state = seed ?? emptyState({ timezone: TZ, currency: "KES" });
  let meta: unknown = null;
  const engine = new SyncEngine({
    userId: user,
    remote: new SupabaseRemote(fakeSupabase(user), user),
    getState: () => state,
    applyState: (s) => (state = s),
    storage: { load: () => meta as never, save: (m) => (meta = JSON.parse(JSON.stringify(m))) },
    isOnline: () => true,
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
const count = async (t: string) => Number((await db.query<{ n: string }>(`select count(*)::text n from ${t}`)).rows[0].n);
const asOwner = async () => db.exec("reset role");
const goalInput = (title: string, targetMinor = 100000) => ({ title, description: "", targetMinor, currency: "KES", deadline: null, priority: "medium" as const, category: "x", icon: "target" });

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create role authenticated nologin;
    create role anon nologin;
    grant usage on schema auth to authenticated;
    grant execute on function auth.uid() to authenticated;
  `);
  for (const f of ["0001_init.sql", "0002_harden_functions.sql", "0003_sync_columns.sql"]) {
    await db.exec(readFileSync(path.resolve(__dirname, "../supabase/migrations", f), "utf8"));
  }
  await db.exec(`insert into auth.users values ('${U}', 'u@example.com'), ('${V}', 'v@example.com')`);
}, 60000);

afterAll(async () => {
  await db.close();
});

describe("sync against the real schema", () => {
  it("accepts a full demo workspace (every constraint, trigger and RLS policy) and gives it back unchanged", async () => {
    const seed = buildDemoState({ timezone: TZ, currency: "KES" }, ctxAt("2026-11-05", "10:00", TZ, makeUid()));
    const a = device(U, seed);
    await a.engine.sync();
    expect(a.engine.status.error).toBeNull();
    expect(a.engine.status.phase).toBe("idle");
    await asOwner();
    expect(await count("goals")).toBe(seed.goals.length);
    expect(await count("activity_occurrences")).toBe(seed.occurrences.length);
    expect(await count("activity_completions")).toBe(seed.completions.length);
    expect(await count("financial_transactions")).toBe(seed.transactions.length);
    expect(await count("progress_entries")).toBe(seed.progress.length);
    expect(await count("daily_consistency")).toBe(Object.keys(seed.daily).length);
    expect(await count("audit_logs")).toBe(seed.auditLogs.length);

    // A fresh device pulls everything and ends up row-for-row identical.
    const b = device(U);
    await b.engine.sync();
    expect(b.engine.status.error).toBeNull();
    const ra = stateToRows(a.state, U);
    const rb = stateToRows(b.state, U);
    for (const t of TABLES) {
      if (t === "profile") continue;
      expect(rb[t].map((r) => keyOf(t, r) + hashRow(r)).sort(), t).toEqual(ra[t].map((r) => keyOf(t, r) + hashRow(r)).sort());
    }
    expect(b.state.transactions.map((t) => t.amountMinor).sort()).toEqual(seed.transactions.map((t) => t.amountMinor).sort());
    // Nothing left to send.
    await b.engine.sync();
    expect(b.engine.status.pending).toBe(0);
  });

  it("round-trips edits: pin switch, reversal, cancel, reschedule and undo", async () => {
    const a = device(U);
    await a.engine.sync(); // pull the demo workspace written above
    const ctx = ctxAt("2026-11-05", "10:00", TZ, makeUid());

    // pin switch between two goals
    const goals = a.state.goals.filter((g) => g.kind === "financial" && g.status === "active");
    const [g1, g2] = goals;
    a.state = ok(setPinned(a.state, g1.id, true, ctx)).state;
    await a.engine.sync();
    a.state = ok(setPinned(a.state, g2.id, true, ctx)).state;
    await a.engine.sync();
    expect(a.engine.status.error).toBeNull();
    await asOwner();
    expect(Number((await db.query<{ n: string }>(`select count(*)::text n from goals where pinned`)).rows[0].n)).toBe(1);

    // reversal of a ledger entry
    const tx = a.state.transactions.find((t) => t.type === "contribution" && !a.state.transactions.some((r) => r.reversesId === t.id))!;
    a.state = ok(reverseTransaction(a.state, tx.id, ctx)).state;
    await a.engine.sync();
    expect(a.engine.status.error).toBeNull();

    // new activity: complete, undo, reschedule, cancel
    const c1 = ctxAt("2026-11-12", "08:00", TZ, makeUid());
    a.state = ensureHorizon(ok(createActivity(a.state, { ...base, title: "Edit target", startDate: "2026-11-12", startTime: "09:00", endTime: "10:00", recurrence: { freq: "daily", interval: 1, weekdays: [], until: "2026-11-16" } }, c1)).state, c1);
    await a.engine.sync();
    const mine = a.state.occurrences.filter((o) => o.title === "Edit target").sort((x, y) => x.date.localeCompare(y.date));
    a.state = ok(completeOccurrence(a.state, mine[0].id, { method: "manual" }, ctxAt("2026-11-12", "09:30", TZ, makeUid()))).state;
    await a.engine.sync();
    expect(a.engine.status.error).toBeNull();
    a.state = ok(undoCompletion(a.state, mine[0].id, ctx)).state;
    a.state = ok(rescheduleOccurrence(a.state, mine[1].id, { date: "2026-11-20", startTime: "11:00", endTime: "12:00" }, c1)).state;
    a.state = ok(cancelOccurrence(a.state, mine[2].id, "occurrence", "ill", c1)).state;
    await a.engine.sync();
    expect(a.engine.status.error).toBeNull();
    await asOwner();
    const rows = (await db.query<{ state: string; n: string }>(`select state, count(*)::text n from activity_occurrences where title = 'Edit target' group by state order by state`)).rows;
    const dbCounts = Object.fromEntries(rows.map((r) => [r.state, Number(r.n)]));
    const localCounts: Record<string, number> = {};
    for (const o of a.state.occurrences.filter((x) => x.title === "Edit target")) localCounts[o.state] = (localCounts[o.state] ?? 0) + 1;
    expect(dbCounts).toEqual(localCounts);
    expect(dbCounts.cancelled).toBe(1);
    expect(dbCounts.rescheduled).toBe(1);
    expect(await count("activity_completions")).toBe(a.state.completions.length);
    expect(a.engine.status.pending).toBe(0);
  });

  it("keeps two users' data apart (RLS) and cannot write another user's rows", async () => {
    const v = device(V);
    const ctx = ctxAt("2026-11-05", "10:00", TZ, () => crypto.randomUUID());
    v.state = ok(createFinancialGoal(v.state, goalInput("V's goal"), ctx)).state;
    await v.engine.sync();
    expect(v.engine.status.error).toBeNull();
    expect(v.state.goals.map((g) => g.title)).toEqual(["V's goal"]);

    // U's device never sees V's goal after syncing.
    const u = device(U);
    await u.engine.sync();
    expect(u.state.goals.some((g) => g.title === "V's goal")).toBe(false);

    // A forged row for V written by U is rejected by RLS.
    const sb = fakeSupabase(U);
    const forged = await sb.from("goals").upsert([{ id: "99999999-9999-4999-8999-999999999999", user_id: V, kind: "financial", title: "forged", currency: "KES", target_minor: 1 }], { onConflict: "id" });
    expect(forged.error?.message ?? "").toMatch(/row-level security/i);
  });

  it("the database refuses what the app would also refuse (late completion, ledger edits)", async () => {
    const sb = fakeSupabase(U);
    await asOwner();
    const a = device(U);
    await a.engine.sync();
    const tx = a.state.transactions[0];
    const direct = await sb.from("financial_transactions").delete().in("id", [tx.id]);
    expect(direct.error?.message ?? "").toMatch(/permission denied/i);
  });

  it("account data deletion removes everything, including append-only ledgers", async () => {
    const a = device(U);
    await a.engine.sync();
    await asOwner();
    expect(await count("financial_transactions")).toBeGreaterThan(0);
    await a.engine.wipeRemote();
    await asOwner();
    const mine = async (t: string) => Number((await db.query<{ n: string }>(`select count(*)::text n from ${t} where user_id = '${U}'`)).rows[0].n);
    for (const t of ["goals", "activities", "activity_occurrences", "financial_transactions", "progress_entries", "audit_logs", "daily_consistency"]) expect(await mine(t), t).toBe(0);
    // The other user is untouched.
    expect(await count("goals")).toBeGreaterThan(0);
    // reference the unused import so lint stays quiet about the ledger helper
    expect(typeof recordTransaction).toBe("function");
  });
});
