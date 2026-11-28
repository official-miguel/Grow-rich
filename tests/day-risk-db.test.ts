/** Migration 0005 on the real schema: who is warned, when, about what, once per day, and locked away from browsers. */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string): Promise<T[]> => (await db.query<T>(sql)).rows;
const as = async (role: string | null) => {
  await db.exec("reset role");
  if (role) await db.exec(`set role ${role}`);
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create role authenticated nologin; create role anon nologin; create role service_role nologin bypassrls;
    grant usage on schema auth to authenticated, service_role;
    grant execute on function auth.uid() to authenticated, service_role;
  `);
  for (const f of ["0001_init.sql", "0002_harden_functions.sql", "0003_sync_columns.sql", "0004_push.sql", "0005_day_risk.sql", "0006_rest_days.sql"]) await db.exec(readFileSync(path.resolve(__dirname, "../supabase/migrations", f), "utf8"));
  await db.exec(`grant usage on schema public to service_role; grant all on all tables in schema public to service_role;`);
  await db.exec(`insert into auth.users values ('${A}', 'a@x.com'), ('${B}', 'b@x.com')`);
  await db.exec(`update profiles set timezone = 'Africa/Nairobi' where id = '${A}'; update profiles set timezone = 'UTC', prefs = '{"dayRisk":{"enabled":false,"at":"21:00"}}' where id = '${B}'`);
  for (const u of [A, B]) await db.exec(`insert into push_tokens (user_id, token) values ('${u}', '${`tok-${u.slice(0, 4)}`.padEnd(30, "z")}')`);
  const act = async (u: string) => (await q<{ id: string }>(`insert into activities (user_id, title, timezone) values ('${u}', 'x', 'UTC') returning id`))[0].id;
  const occ = async (u: string, a: string, title: string, start: string, end: string | null, over: { required?: boolean; state?: string; date?: string } = {}) =>
    (
      await q<{ id: string }>(`insert into activity_occurrences (user_id, activity_id, occurrence_date, start_time, end_time, title, timezone, required, state, cancelled_at)
      values ('${u}', '${a}', '${over.date ?? "2026-11-05"}', '${start}', ${end ? `'${end}'` : "null"}, '${title}', 'Africa/Nairobi', ${over.required ?? true}, '${over.state ?? "scheduled"}', ${over.state === "cancelled" ? "now()" : "null"}) returning id`)
    )[0].id;
  const aa = await act(A);
  const done = await occ(A, aa, "Done already", "06:00", "07:00");
  await db.exec(`insert into activity_completions (user_id, occurrence_id, method, completed_at) values ('${A}', '${done}', 'manual', '2026-11-05T04:00:00Z')`);
  await occ(A, aa, "Gym", "17:00", "21:00");
  await occ(A, aa, "Journal", "20:00", null);
  await occ(A, aa, "Optional walk", "19:00", "20:00", { required: false });
  await occ(A, aa, "Cancelled", "19:00", "20:00", { state: "cancelled" });
  await occ(A, aa, "Tomorrow", "10:00", "11:00", { date: "2026-11-06" });
  await occ(A, aa, "Over already", "05:00", "06:00"); // deadline 06:00 Nairobi = 03:00Z, long past at the check time
  const ab = await act(B);
  await occ(B, ab, "B task", "17:00", "21:00");
  // Chain: green 30 Oct, RED 31 Oct (resets), green 1 Nov, neutral 2 Nov (ignored), green 3 and 4 Nov => streak 3.
  await db.exec(`insert into daily_consistency (user_id, day, status, required_total, completed, missed, pending, engine_version) values
    ('${A}', '2026-10-30', 'green', 1, 1, 0, 0, 1), ('${A}', '2026-10-31', 'red', 1, 0, 1, 0, 1),
    ('${A}', '2026-11-01', 'green', 1, 1, 0, 0, 1), ('${A}', '2026-11-02', 'neutral', 0, 0, 0, 0, 1),
    ('${A}', '2026-11-03', 'green', 1, 1, 0, 0, 1), ('${A}', '2026-11-04', 'green', 1, 1, 0, 0, 1)`);
}, 90000);

afterAll(async () => {
  await db.close();
});

describe("day risk (database)", () => {
  it("lists only open required work for that local day, soonest deadline first, with the live streak", async () => {
    await as("service_role");
    const rows = await q<{ title: string; streak: number }>(`select title, streak from day_risk_rows('${A}', '2026-11-05', '2026-11-05T17:30:00Z')`); // 20:30 local: Gym (ends 21:00) and Journal (end of day) are open
    expect(rows.map((r) => r.title)).toEqual(["Gym", "Journal"]);
    expect(rows[0].streak).toBe(3);
  });

  it("is due inside the user's local window only, and honours the opt-out", async () => {
    await as("service_role");
    const at = async (iso: string) => (await q<{ user_id: string }>(`select user_id from due_day_risks('${iso}')`)).map((r) => r.user_id);
    expect(await at("2026-11-05T18:10:00Z")).toEqual([A]); // 21:10 Nairobi; B opted out despite open work and a device
    expect(await at("2026-11-05T17:30:00Z")).toEqual([]); // 20:30 local: too early
    expect(await at("2026-11-05T20:30:00Z")).toEqual([]); // 23:30 local: past the 90-minute window
  });

  it("is claimed once per local day", async () => {
    await as("service_role");
    const c = async (day: string) => (await q<{ c: boolean }>(`select claim_day_risk('${A}', '${day}') as c`))[0].c;
    expect([await c("2026-11-05"), await c("2026-11-05"), await c("2026-11-06")]).toEqual([true, false, true]);
    expect((await q(`select * from due_day_risks('2026-11-05T18:10:00Z')`)).length).toBe(0);
  });

  it("honours a custom time, and no open work means no warning", async () => {
    await as(null);
    await db.exec(`update profiles set prefs = '{"dayRisk":{"enabled":true,"at":"19:15"}}' where id = '${A}'; delete from push_risk_sent`);
    await as("service_role");
    expect((await q<{ user_id: string }>(`select user_id from due_day_risks('2026-11-05T16:20:00Z')`)).map((r) => r.user_id)).toEqual([A]); // 19:20 local
    await as(null);
    await db.exec(`update activity_occurrences set state = 'completed' where user_id = '${A}' and title in ('Gym', 'Journal')`);
    await as("service_role");
    expect((await q(`select * from due_day_risks('2026-11-05T16:20:00Z')`)).length).toBe(0);
  });

  it("is locked away from browser roles", async () => {
    for (const role of ["authenticated", "anon"]) {
      await as(role);
      for (const sql of [`select * from due_day_risks(now())`, `select * from day_risk_rows('${A}', current_date, now())`, `select claim_day_risk('${A}', current_date)`, `select * from push_risk_sent`]) {
        await expect(db.query(sql), `${role}: ${sql}`).rejects.toThrow(/permission denied/i);
      }
    }
  });
});

describe("rest days (database)", () => {
  it("no warning and no open rows on a declared rest day, and nothing changes for other days", async () => {
    await as(null);
    // restore open work for A on the 5th (the earlier test completed it) and a fresh claim slot
    await db.exec(`update activity_occurrences set state = 'scheduled' where user_id = '${A}' and title in ('Gym', 'Journal'); delete from push_risk_sent`);
    await as("service_role");
    expect((await q(`select * from day_risk_rows('${A}', '2026-11-05', '2026-11-05T16:20:00Z')`)).length).toBe(2);
    expect((await q(`select * from due_day_risks('2026-11-05T16:20:00Z')`)).length).toBe(1);
    await as(null);
    await db.exec(`update profiles set prefs = jsonb_set(prefs, '{restDays}', '[{"date":"2026-11-05","reason":"sick","note":"","createdAt":"x"}]') where id = '${A}'`);
    await as("service_role");
    expect((await q(`select * from day_risk_rows('${A}', '2026-11-05', '2026-11-05T16:20:00Z')`)).length).toBe(0);
    expect((await q(`select * from due_day_risks('2026-11-05T16:20:00Z')`)).length).toBe(0);
    // another day with a rest day set is unaffected; malformed data does not break the function
    await as(null);
    await db.exec(`update profiles set prefs = jsonb_set(prefs, '{restDays}', '"oops"') where id = '${A}'`);
    await as("service_role");
    expect((await q(`select * from day_risk_rows('${A}', '2026-11-05', '2026-11-05T16:20:00Z')`)).length).toBe(2);
  });
});
