/** Migration 0004 on the real schema: due-reminder/digest selection, atomic claims, token ownership and lock-down. */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const TOKEN_A = "token-a-".padEnd(40, "x");
let db: PGlite;

async function as(user: string | null, role = "authenticated") {
  await db.exec("reset role");
  if (user) {
    await db.exec(`select set_config('request.jwt.claim.sub', '${user}', false)`);
    await db.exec(`set role ${role}`);
  }
}
const q = async <T = Record<string, unknown>>(sql: string): Promise<T[]> => (await db.query<T>(sql)).rows;
async function fails(sql: string): Promise<string> {
  try {
    await db.query(sql);
  } catch (e) {
    return (e as Error).message;
  }
  return "";
}
const server = () => as("00000000-0000-4000-8000-000000000000", "service_role");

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
  for (const f of ["0001_init.sql", "0002_harden_functions.sql", "0003_sync_columns.sql", "0004_push.sql"]) await db.exec(readFileSync(path.resolve(__dirname, "../supabase/migrations", f), "utf8"));
  await db.exec(`grant usage on schema public to service_role; grant all on all tables in schema public to service_role;`);
  await db.exec(`insert into auth.users values ('${A}', 'a@x.com'), ('${B}', 'b@x.com'), ('${C}', 'c@x.com')`);
  // A: Nairobi (UTC+3). B: unusable timezone and times. C: digest switched off.
  await db.exec(`
    update profiles set timezone = 'Africa/Nairobi' where id = '${A}';
    update profiles set timezone = 'Mars/Phobos', prefs = '{"goalDigest":{"morning":"25:99","evening":"oops"}}' where id = '${B}';
    update profiles set timezone = 'UTC', prefs = '{"goalDigest":{"enabled":false,"morning":"08:00","evening":"20:00"}}' where id = '${C}';
  `);
  await db.exec(`
    insert into goals (user_id, kind, title, currency, target_minor, priority, measurement) values
      ('${A}', 'financial', 'Emergency fund', 'KES', 100000, 'critical', null),
      ('${A}', 'personal', 'Read', null, null, 'low', 'completion'),
      ('${B}', 'personal', 'B goal', null, null, 'low', 'completion'),
      ('${C}', 'personal', 'C goal', null, null, 'low', 'completion');
  `);
  await db.exec(`insert into financial_transactions (user_id, goal_id, type, amount_minor, tx_date) select user_id, id, 'contribution', 45000, '2026-11-01' from goals where title = 'Emergency fund'`);
  for (const u of [A, B, C]) await db.exec(`insert into push_tokens (user_id, token) values ('${u}', '${`seed-${u.slice(0, 4)}`.padEnd(30, "z")}')`);
}, 90000);

afterAll(async () => {
  await db.close();
});

describe("push tokens", () => {
  it("a user registers a device through the function, sees only their own, and cannot write directly", async () => {
    await as(A);
    await db.query(`select register_push_token('${TOKEN_A}', 'TestBrowser')`);
    expect((await q(`select token from push_tokens`)).length).toBe(2); // seed + registered, both A's
    expect(await fails(`insert into push_tokens (user_id, token) values ('${A}', '${"direct-insert-".padEnd(30, "q")}')`)).toMatch(/permission denied/i);
    expect(await fails(`update push_tokens set user_id = '${B}'`)).toMatch(/permission denied/i);
    await as(B);
    expect((await q(`select token from push_tokens`)).every((r) => String((r as { token: string }).token).startsWith("seed-bbbb"))).toBe(true);
  });

  it("a shared browser's token is re-homed to whoever registers it next", async () => {
    await as(B);
    await db.query(`select register_push_token('${TOKEN_A}', 'Shared')`);
    await server();
    const owner = await q<{ user_id: string }>(`select user_id from push_tokens where token = '${TOKEN_A}'`);
    expect(owner).toEqual([{ user_id: B }]);
    await as(A);
    expect((await q(`select token from push_tokens where token = '${TOKEN_A}'`)).length).toBe(0);
  });

  it("requires a signed-in user", async () => {
    await as(null);
    await db.exec("set role authenticated");
    await db.exec(`select set_config('request.jwt.claim.sub', '', false)`);
    expect(await fails(`select register_push_token('${"n".repeat(30)}', '')`)).toMatch(/not signed in/i);
  });
});

describe("server-only functions are locked away from browsers", () => {
  it("authenticated users cannot call them or read the dedupe tables", async () => {
    await as(A);
    for (const call of [
      `select * from due_push_reminders(now())`,
      `select * from due_goal_digests(now())`,
      `select claim_goal_digest('${A}', current_date, 'morning')`,
      `select * from digest_goal_rows('${A}')`,
      `select * from push_sent`,
      `select * from push_digest_sent`,
    ]) expect(await fails(call), call).toMatch(/permission denied/i);
  });
});

describe("activity reminders", () => {
  let due = "";
  beforeAll(async () => {
    await db.exec("reset role");
    const act = (await q<{ id: string }>(`insert into activities (user_id, title, timezone) values ('${A}', 'Run', 'Africa/Nairobi') returning id`))[0].id;
    const occ = async (title: string, start: string, minutes: number | null, state = "scheduled") =>
      (await q<{ id: string }>(`insert into activity_occurrences (user_id, activity_id, occurrence_date, start_time, title, timezone, reminder_minutes, state, cancelled_at) values ('${A}', '${act}', '2026-11-05', '${start}', '${title}', 'Africa/Nairobi', ${minutes ?? "null"}, '${state}', ${state === "cancelled" ? "now()" : "null"}) returning id`))[0].id;
    due = await occ("Due now", "08:10", 10); // 05:10Z start, fires 05:00Z
    await occ("Later", "08:30", 5); // fires 05:25Z
    await occ("No reminder", "08:05", null);
    await occ("Cancelled", "08:10", 10, "cancelled");
  });

  it("selects only reminders whose time has come, for scheduled activities that want one", async () => {
    await server();
    const rows = await q<{ title: string; token: string; minutes_before: number }>(`select title, token, minutes_before from due_push_reminders('2026-11-05T05:01:00Z')`);
    // One row per device of the owner. A has one device left (the other was re-homed to B above), so exactly one row.
    expect(rows.map((r) => r.title)).toEqual(["Due now"]);
    expect(rows[0].token.startsWith("seed-aaaa")).toBe(true);
  });

  it("does not resurrect old reminders and claims each exactly once", async () => {
    await server();
    expect((await q(`select * from due_push_reminders('2026-11-05T06:00:00Z')`)).length).toBe(0); // fired > 10 min ago and activity under way
    const first = (await q<{ c: boolean }>(`select claim_push_reminder('${due}', 10) as c`))[0].c;
    const again = (await q<{ c: boolean }>(`select claim_push_reminder('${due}', 10) as c`))[0].c;
    expect([first, again]).toEqual([true, false]);
    expect((await q(`select * from due_push_reminders('2026-11-05T05:01:00Z')`)).length).toBe(0);
  });
});

describe("goal digests", () => {
  it("morning: due once the user's LOCAL time reaches 08:00, only for users with goals and digest on", async () => {
    await server();
    // 05:10Z = 08:10 in Nairobi. B has bad data (skipped, no crash); C switched the digest off.
    const rows = await q<{ user_id: string; slot: string; local_day: string }>(`select user_id, slot, local_day::text from due_goal_digests('2026-11-05T05:10:00Z')`);
    expect(rows.map((r) => [r.user_id, r.slot])).toEqual([[A, "morning"]]);
    expect(rows[0].local_day).toBe("2026-11-05");
    expect((await q(`select * from due_goal_digests('2026-11-05T04:30:00Z')`)).length).toBe(0); // 07:30 local: too early
    expect((await q(`select * from due_goal_digests('2026-11-05T10:00:00Z')`)).length).toBe(0); // 13:00 local: between slots
  });

  it("evening slot, and each slot is claimed once per local day", async () => {
    await server();
    const ev = await q<{ slot: string }>(`select slot from due_goal_digests('2026-11-05T17:10:00Z')`); // 20:10 local
    expect(ev.map((r) => r.slot)).toEqual(["evening"]);
    const c = async (slot: string) => (await q<{ c: boolean }>(`select claim_goal_digest('${A}', '2026-11-05', '${slot}') as c`))[0].c;
    expect([await c("morning"), await c("morning"), await c("evening")]).toEqual([true, false, true]);
    expect((await q(`select * from due_goal_digests('2026-11-05T05:10:00Z')`)).length).toBe(0);
    expect((await q(`select * from due_goal_digests('2026-11-06T05:10:00Z')`)).length).toBe(1); // next local day starts fresh
  });

  it("digest_goal_rows returns every active goal with computed progress", async () => {
    await server();
    const rows = await q<{ title: string; priority: string; progress: string | number }>(`select title, priority, progress from digest_goal_rows('${A}')`);
    const byTitle = Object.fromEntries(rows.map((r) => [r.title, r]));
    expect(Object.keys(byTitle).sort()).toEqual(["Emergency fund", "Read"]);
    expect(Number(byTitle["Emergency fund"].progress)).toBe(45000);
    expect(byTitle["Emergency fund"].priority).toBe("critical");
  });

  it("honours custom times, and ignores goals that are not active", async () => {
    await db.exec("reset role");
    await db.exec(`update profiles set prefs = '{"goalDigest":{"enabled":true,"morning":"06:30","evening":"21:15"}}' where id = '${A}'`);
    await server();
    expect((await q<{ slot: string }>(`select slot from due_goal_digests('2026-11-07T03:45:00Z')`)).map((r) => r.slot)).toEqual(["morning"]); // 06:45 local
    expect((await q<{ slot: string }>(`select slot from due_goal_digests('2026-11-07T18:20:00Z')`)).map((r) => r.slot)).toEqual(["evening"]); // 21:20 local
    await db.exec("reset role");
    await db.exec(`update goals set status = 'archived' where user_id = '${A}'`);
    await server();
    expect((await q(`select * from due_goal_digests('2026-11-07T03:45:00Z')`)).length).toBe(0);
  });
});
