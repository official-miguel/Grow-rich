-- "Your day is at risk" push: one notification per user per local day, sent at the user's chosen evening time,
-- ONLY when required activities are still open (so the chain can still be saved). Server-only, like 0004.

create table public.push_risk_sent (
  user_id uuid not null references public.profiles(id) on delete cascade,
  local_day date not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, local_day)
);
alter table public.push_risk_sent enable row level security; -- no policies: clients cannot read or write it

-- Open required work for one user's local day: scheduled, required, not completed, deadline still ahead.
-- `streak` = green days since the last red day (neutral days neither add nor break), counted before p_day.
create or replace function public.day_risk_rows(p_user uuid, p_day date, p_now timestamptz)
returns table (title text, start_time time, end_time time, deadline_at timestamptz, streak integer)
language sql stable set search_path = public as $$
  select o.title, o.start_time, o.end_time, o.deadline_at,
         (select count(*)::int from public.daily_consistency d
           where d.user_id = p_user and d.status = 'green' and d.day < p_day
             and d.day > coalesce((select max(r.day) from public.daily_consistency r where r.user_id = p_user and r.status = 'red' and r.day < p_day), date '0001-01-01'))
  from public.activity_occurrences o
  where o.user_id = p_user
    and o.occurrence_date = p_day
    and o.required
    and o.state = 'scheduled'
    and o.deadline_at > p_now
    and not exists (select 1 from public.activity_completions c where c.occurrence_id = o.id)
  order by o.deadline_at, o.start_time, o.title
$$;

-- Users whose local time is inside [at, at + grace), who opted in (default on), have a device, have open required work,
-- and were not already warned today. Invalid times/timezones fall back / are skipped instead of failing the run.
create or replace function public.due_day_risks(p_now timestamptz, p_grace interval default interval '90 minutes')
returns table (user_id uuid, timezone text, local_day date, time_format text, token text)
language sql stable set search_path = public as $$
  with u as (
    select p.id as uid, p.timezone as tz, p.time_format as tf,
           (p_now at time zone p.timezone) as local_now,
           case when p.prefs #>> '{dayRisk,at}' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then (p.prefs #>> '{dayRisk,at}')::time else time '21:00' end as at
    from public.profiles p
    where coalesce(p.prefs #>> '{dayRisk,enabled}', 'true') <> 'false'
      and p.timezone in (select name from pg_timezone_names)
  )
  select u.uid, u.tz, u.local_now::date, u.tf, t.token
  from u
  join public.push_tokens t on t.user_id = u.uid
  where u.local_now >= (u.local_now::date + u.at)
    and u.local_now <  (u.local_now::date + u.at) + p_grace
    and exists (select 1 from public.day_risk_rows(u.uid, u.local_now::date, p_now))
    and not exists (select 1 from public.push_risk_sent s where s.user_id = u.uid and s.local_day = u.local_now::date)
$$;

create or replace function public.claim_day_risk(p_user uuid, p_day date)
returns boolean
language plpgsql set search_path = public as $$
declare n integer;
begin
  insert into public.push_risk_sent (user_id, local_day) values (p_user, p_day) on conflict do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.day_risk_rows(uuid, date, timestamptz)',
    'public.due_day_risks(timestamptz, interval)',
    'public.claim_day_risk(uuid, date)'
  ] loop
    execute format('revoke execute on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke execute on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke execute on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.push_risk_sent from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on public.push_risk_sent from authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant all on public.push_risk_sent to service_role; end if;
end $$;
