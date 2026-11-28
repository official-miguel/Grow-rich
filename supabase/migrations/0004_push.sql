-- Push notifications (Firebase Cloud Messaging).
--  * push_tokens      : one row per device that opted in. Owner-only via RLS; claimed through register_push_token().
--  * push_sent        : which activity reminders were already pushed (server-side dedupe).
--  * push_digest_sent : which morning/evening goal digests were already pushed for a user's local day.
--  * due_* / claim_* / digest_goal_rows: called ONLY by the server (service role) from /api/cron/push.
--    They are revoked from the browser roles so a signed-in user can never trigger or read another user's pushes.

create table public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  token text not null unique check (char_length(token) between 20 and 4096),
  platform text not null default 'web' check (platform in ('web')),
  user_agent text not null default '' check (char_length(user_agent) <= 300),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index push_tokens_user_idx on public.push_tokens (user_id);
alter table public.push_tokens enable row level security;
create policy push_tokens_select on public.push_tokens for select using (user_id = auth.uid());
create policy push_tokens_delete on public.push_tokens for delete using (user_id = auth.uid());
-- No direct INSERT/UPDATE: a device token that already belongs to someone else (shared browser) must be re-homed,
-- which RLS alone cannot allow safely. register_push_token() does exactly that, only for the caller.

create or replace function public.register_push_token(p_token text, p_user_agent text default '')
returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in' using errcode = '28000'; end if;
  insert into public.push_tokens (user_id, token, user_agent)
  values (auth.uid(), p_token, left(coalesce(p_user_agent, ''), 300))
  on conflict (token) do update set user_id = auth.uid(), user_agent = excluded.user_agent, last_seen_at = now();
end $$;

create table public.push_sent (
  occurrence_id uuid not null references public.activity_occurrences(id) on delete cascade,
  minutes_before integer not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  sent_at timestamptz not null default now(),
  primary key (occurrence_id, minutes_before)
);
alter table public.push_sent enable row level security; -- no policies: clients cannot read or write it

create table public.push_digest_sent (
  user_id uuid not null references public.profiles(id) on delete cascade,
  local_day date not null,
  slot text not null check (slot in ('morning', 'evening')),
  sent_at timestamptz not null default now(),
  primary key (user_id, local_day, slot)
);
alter table public.push_digest_sent enable row level security;

-- Activity reminders whose fire time (start - reminder_minutes) passed within the grace window and were not pushed yet.
create or replace function public.due_push_reminders(p_now timestamptz, p_grace interval default interval '10 minutes')
returns table (user_id uuid, occurrence_id uuid, title text, location text, start_at timestamptz, minutes_before integer, timezone text, time_format text, token text)
language sql stable set search_path = public as $$
  select o.user_id, o.id, o.title, o.location,
         ((o.occurrence_date + o.start_time) at time zone o.timezone),
         o.reminder_minutes, o.timezone, p.time_format, t.token
  from public.activity_occurrences o
  join public.profiles p on p.id = o.user_id and p.reminders_enabled
  join public.push_tokens t on t.user_id = o.user_id
  where o.state = 'scheduled'
    and o.reminder_minutes is not null
    and ((o.occurrence_date + o.start_time) at time zone o.timezone) - make_interval(mins => o.reminder_minutes) between p_now - p_grace and p_now
    and not exists (select 1 from public.push_sent s where s.occurrence_id = o.id and s.minutes_before = o.reminder_minutes)
$$;

create or replace function public.claim_push_reminder(p_occurrence uuid, p_minutes integer)
returns boolean
language plpgsql set search_path = public as $$
declare n integer;
begin
  insert into public.push_sent (occurrence_id, minutes_before, user_id)
  select id, p_minutes, user_id from public.activity_occurrences where id = p_occurrence
  on conflict do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- Goal digests due now: the user's local time is inside [slot time, slot time + grace) and that slot was not sent today.
-- Robust against bad data: an invalid time string falls back to the default, an unknown timezone is skipped.
create or replace function public.due_goal_digests(p_now timestamptz, p_grace interval default interval '90 minutes')
returns table (user_id uuid, timezone text, slot text, local_day date, time_format text, token text)
language sql stable set search_path = public as $$
  with u as (
    select p.id as uid, p.timezone as tz, p.time_format as tf,
           (p_now at time zone p.timezone) as local_now,
           case when p.prefs #>> '{goalDigest,morning}' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then (p.prefs #>> '{goalDigest,morning}')::time else time '08:00' end as morning,
           case when p.prefs #>> '{goalDigest,evening}' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then (p.prefs #>> '{goalDigest,evening}')::time else time '20:00' end as evening
    from public.profiles p
    where coalesce(p.prefs #>> '{goalDigest,enabled}', 'true') <> 'false'
      and p.timezone in (select name from pg_timezone_names)
  )
  select u.uid, u.tz, s.slot, u.local_now::date, u.tf, t.token
  from u
  cross join lateral (values ('morning', u.morning), ('evening', u.evening)) as s(slot, at)
  join public.push_tokens t on t.user_id = u.uid
  where u.local_now >= (u.local_now::date + s.at)
    and u.local_now <  (u.local_now::date + s.at) + p_grace
    and exists (select 1 from public.goals g where g.user_id = u.uid and g.status = 'active')
    and not exists (select 1 from public.push_digest_sent d where d.user_id = u.uid and d.local_day = u.local_now::date and d.slot = s.slot)
$$;

create or replace function public.claim_goal_digest(p_user uuid, p_day date, p_slot text)
returns boolean
language plpgsql set search_path = public as $$
declare n integer;
begin
  insert into public.push_digest_sent (user_id, local_day, slot) values (p_user, p_day, p_slot) on conflict do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- Everything the digest needs about a user's active goals, progress computed the same way the app does it.
create or replace function public.digest_goal_rows(p_user uuid)
returns table (id uuid, kind text, title text, priority text, deadline date, currency text, target_minor bigint, measurement text, target_value integer, unit text, progress bigint, milestones_total integer, milestones_done integer)
language sql stable set search_path = public as $$
  select g.id, g.kind, g.title, g.priority, g.deadline, g.currency, g.target_minor, g.measurement, g.target_value, g.unit,
         case when g.kind = 'financial' then public.goal_net_minor(g.id)
              else coalesce((select sum(e.delta) from public.progress_entries e where e.goal_id = g.id), 0)::bigint end,
         (select count(*)::int from public.goal_milestones m where m.goal_id = g.id),
         (select count(*)::int from public.goal_milestones m where m.goal_id = g.id and m.done_at is not null)
  from public.goals g
  where g.user_id = p_user and g.status = 'active'
$$;

-- Server-only. (`anon`/`authenticated` exist on Supabase; `service_role` keeps its own grant.)
do $$
declare f text;
begin
  foreach f in array array[
    'public.due_push_reminders(timestamptz, interval)',
    'public.claim_push_reminder(uuid, integer)',
    'public.due_goal_digests(timestamptz, interval)',
    'public.claim_goal_digest(uuid, date, text)',
    'public.digest_goal_rows(uuid)'
  ] loop
    execute format('revoke execute on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke execute on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke execute on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- Browser roles: the token function only, and no direct access to the dedupe tables.
  revoke execute on function public.register_push_token(text, text) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke execute on function public.register_push_token(text, text) from anon;
    revoke all on public.push_sent, public.push_digest_sent from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.register_push_token(text, text) to authenticated;
    revoke all on public.push_sent, public.push_digest_sent from authenticated;
    revoke insert, update on public.push_tokens from authenticated;
    grant select, delete on public.push_tokens to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.push_tokens, public.push_sent, public.push_digest_sent to service_role;
  end if;
end $$;
