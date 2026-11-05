/**
 * Runs the real migration against an in-process Postgres (PGlite) and checks constraints,
 * triggers, atomic functions and Row Level Security with two different users.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
let db: PGlite;

async function as(user: string | null) {
  await db.exec("reset role");
  if (user) {
    await db.exec(`select set_config('request.jwt.claim.sub', '${user}', false)`);
    await db.exec("set role authenticated");
  }
}
async function rows<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}
async function fails(sql: string, params: unknown[] = []): Promise<string> {
  try {
    await db.query(sql, params);
  } catch (e) {
    return String((e as Error).message);
  }
  return "";
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create role authenticated nologin;
    grant usage on schema auth to authenticated;
    grant execute on function auth.uid() to authenticated;
  `);
  const sql = readFileSync(path.resolve(__dirname, "../supabase/migrations/0001_init.sql"), "utf8");
  await db.exec(sql);
  await db.exec(`insert into auth.users values ('${A}', 'a@example.com'), ('${B}', 'b@example.com')`);
}, 60000);

afterAll(async () => {
  await db.close();
});

describe("schema + profiles", () => {
  it("creates a profile for each new auth user", async () => {
    await as(A);
    expect((await rows("select id from profiles")).length).toBe(1);
  });
});

describe("constraints", () => {
  it("rejects a zero financial target and mixed-up goal shapes", async () => {
    await as(A);
    expect(await fails(`insert into goals (user_id, kind, title, currency, target_minor) values ('${A}', 'financial', 'x', 'KES', 0)`)).not.toBe("");
    expect(await fails(`insert into goals (user_id, kind, title) values ('${A}', 'financial', 'no target')`)).not.toBe("");
    expect(await fails(`insert into goals (user_id, kind, title) values ('${A}', 'personal', 'no measurement')`)).not.toBe("");
  });
  it("allows one pinned goal per user", async () => {
    await as(A);
    await db.query(`insert into goals (user_id, kind, title, currency, target_minor, pinned) values ('${A}', 'financial', 'P1', 'KES', 1000, true)`);
    expect(await fails(`insert into goals (user_id, kind, title, currency, target_minor, pinned) values ('${A}', 'financial', 'P2', 'KES', 1000, true)`)).not.toBe("");
  });
});

describe("activities, deadlines, completions", () => {
  let activity = "";
  let occ = "";
  let lateOcc = "";
  beforeAll(async () => {
    await as(A);
    activity = (await rows<{ id: string }>(`insert into activities (user_id, title, timezone) values ('${A}', 'Run', 'Africa/Nairobi') returning id`))[0].id;
    // Far-future occurrence with an end time, plus one in the distant past.
    occ = (
      await rows<{ id: string }>(
        `insert into activity_occurrences (user_id, activity_id, occurrence_date, start_time, end_time, title, timezone) values ('${A}', '${activity}', '2099-01-10', '07:00', '08:00', 'Run', 'Africa/Nairobi') returning id`,
      )
    )[0].id;
    lateOcc = (
      await rows<{ id: string }>(
        `insert into activity_occurrences (user_id, activity_id, occurrence_date, start_time, end_time, title, timezone) values ('${A}', '${activity}', '2020-01-10', '07:00', '08:00', 'Old', 'Africa/Nairobi') returning id`,
      )
    )[0].id;
  });

  it("computes the deadline in the occurrence's own timezone (end time, else end of local day)", async () => {
    const r = await rows<{ d: string }>(`select to_char(deadline_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') d from activity_occurrences where id = '${occ}'`);
    expect(r[0].d).toBe("2099-01-10 05:00"); // 08:00 +03:00
    const o2 = (
      await rows<{ id: string }>(
        `insert into activity_occurrences (user_id, activity_id, occurrence_date, start_time, title, timezone) values ('${A}', '${activity}', '2099-01-11', '09:00', 'NoEnd', 'Africa/Nairobi') returning id`,
      )
    )[0].id;
    const r2 = await rows<{ d: string }>(`select to_char(deadline_at at time zone 'Africa/Nairobi', 'YYYY-MM-DD HH24:MI:SS') d from activity_occurrences where id = '${o2}'`);
    expect(r2[0].d).toBe("2099-01-11 23:59:59");
  });

  it("completes once; a repeat returns the same record (idempotent) and never duplicates", async () => {
    const a = await rows<{ id: string }>(`select * from complete_occurrence('${occ}', 'widget', null, 'k-1')`);
    const b = await rows<{ id: string }>(`select * from complete_occurrence('${occ}', 'manual', null, 'k-2')`);
    expect(b[0].id).toBe(a[0].id);
    expect((await rows(`select 1 from activity_completions where occurrence_id = '${occ}'`)).length).toBe(1);
    expect((await rows<{ state: string }>(`select state from activity_occurrences where id = '${occ}'`))[0].state).toBe("completed");
    expect(await fails(`insert into activity_completions (user_id, occurrence_id, method) values ('${A}', '${occ}', 'manual')`)).not.toBe("");
  });

  it("refuses late completion unless it is an audited correction with a reason", async () => {
    expect(await fails(`select * from complete_occurrence('${lateOcc}', 'manual')`)).toContain("Deadline passed");
    expect(await fails(`select * from complete_occurrence('${lateOcc}', 'manual', null, null, true)`)).toContain("reason");
    const c = await rows<{ is_correction: boolean }>(`select * from complete_occurrence('${lateOcc}', 'manual', 'Forgot to tick', null, true)`);
    expect(c[0].is_correction).toBe(true);
    const logs = await rows(`select 1 from audit_logs where action = 'activity.completed_correction'`);
    expect(logs.length).toBe(1);
  });
});

describe("financial ledger", () => {
  let goal = "";
  beforeAll(async () => {
    await as(A);
    goal = (await rows<{ id: string }>(`insert into goals (user_id, kind, title, currency, target_minor) values ('${A}', 'financial', 'Laptop', 'KES', 100000) returning id`))[0].id;
  });
  it("records idempotently and computes the net with integers", async () => {
    const a = await rows<{ id: string }>(`select * from record_transaction('${goal}', 'contribution', 60000, '2025-01-01', 'a', 'tx-1')`);
    const again = await rows<{ id: string }>(`select * from record_transaction('${goal}', 'contribution', 60000, '2025-01-01', 'a', 'tx-1')`);
    expect(again[0].id).toBe(a[0].id);
    expect((await rows<{ n: string }>(`select goal_net_minor('${goal}')::text n`))[0].n).toBe("60000");
  });
  it("rejects over-withdrawal and zero amounts", async () => {
    expect(await fails(`select * from record_transaction('${goal}', 'withdrawal', 70000, '2025-01-02')`)).toContain("Cannot withdraw");
    expect(await fails(`select * from record_transaction('${goal}', 'contribution', 0, '2025-01-02')`)).not.toBe("");
  });
  it("auto-completes at the target, and reopens after a reversing adjustment", async () => {
    await db.query(`select * from record_transaction('${goal}', 'contribution', 45000, '2025-01-03', 'b', 'tx-2')`);
    expect((await rows<{ status: string }>(`select status from goals where id = '${goal}'`))[0].status).toBe("completed");
    const over = (await rows<{ n: string }>(`select goal_net_minor('${goal}')::text n`))[0].n;
    expect(over).toBe("105000"); // overfunded amounts are preserved
    const last = (await rows<{ id: string }>(`select id from financial_transactions where idempotency_key = 'tx-2'`))[0].id;
    await db.query(`insert into financial_transactions (user_id, goal_id, type, amount_minor, tx_date, reverses_id) values ('${A}', '${goal}', 'adjustment', -45000, '2025-01-04', '${last}')`);
    expect(await fails(`insert into financial_transactions (user_id, goal_id, type, amount_minor, tx_date, reverses_id) values ('${A}', '${goal}', 'adjustment', -45000, '2025-01-04', '${last}')`)).not.toBe("");
    expect((await rows<{ n: string }>(`select goal_net_minor('${goal}')::text n`))[0].n).toBe("60000");
  });
  it("is append-only: the API role cannot update or delete, and triggers stop even privileged roles", async () => {
    await as(A);
    expect(await fails(`update financial_transactions set amount_minor = 1`)).toContain("permission denied");
    expect(await fails(`delete from financial_transactions`)).toContain("permission denied");
    expect(await fails(`update audit_logs set action = $$x$$`)).toContain("permission denied");
    await as(null); // privileged session (e.g. service role / owner)
    expect(await fails(`update financial_transactions set amount_minor = 1`)).toContain("append-only");
    expect(await fails(`delete from financial_transactions`)).toContain("append-only");
    expect(await fails(`delete from audit_logs`)).toContain("append-only");
  });
});

describe("row level security", () => {
  it("user B cannot see user A's data", async () => {
    await as(B);
    for (const t of ["goals", "activities", "activity_occurrences", "activity_completions", "financial_transactions", "audit_logs"]) {
      expect((await rows(`select 1 from ${t}`)).length, t).toBe(0);
    }
    expect((await rows("select id from profiles")).map((r) => (r as { id: string }).id)).toEqual([B]);
  });
  it("user B cannot modify or delete user A's rows", async () => {
    await as(B);
    const r = await db.query(`update goals set title = 'hacked'`);
    expect(r.affectedRows).toBe(0);
    const d = await db.query(`delete from activities`);
    expect(d.affectedRows).toBe(0);
    await as(A);
    expect((await rows<{ title: string }>(`select title from goals where title = 'hacked'`)).length).toBe(0);
  });
  it("user B cannot insert rows owned by A, nor attach rows to A's parents", async () => {
    await as(B);
    expect(await fails(`insert into goals (user_id, kind, title, currency, target_minor) values ('${A}', 'financial', 'forged', 'KES', 5)`)).toContain("row-level security");
    await as(A);
    const goal = (await rows<{ id: string }>(`select id from goals where kind = 'financial' limit 1`))[0].id;
    const act = (await rows<{ id: string }>(`select id from activities limit 1`))[0].id;
    await as(B);
    // Composite foreign keys make cross-user references impossible even with a valid user_id of B.
    expect(await fails(`insert into financial_transactions (user_id, goal_id, type, amount_minor, tx_date) values ('${B}', '${goal}', 'contribution', 5, '2025-01-01')`)).not.toBe("");
    expect(await fails(`insert into activity_occurrences (user_id, activity_id, occurrence_date, start_time, title, timezone) values ('${B}', '${act}', '2099-02-01', '07:00', 'x', 'UTC')`)).not.toBe("");
    expect(await fails(`select * from record_transaction('${goal}', 'contribution', 5, '2025-01-01')`)).toContain("Goal not found");
  });
  it("anonymous (no role session) sees nothing", async () => {
    await db.exec("reset role");
    await db.exec("select set_config('request.jwt.claim.sub', '', false)");
    await db.exec("set role authenticated");
    expect((await rows("select 1 from goals")).length).toBe(0);
  });
});
