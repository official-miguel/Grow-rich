-- Project Focus: initial schema
-- Principles
--  * Every user-owned row carries user_id; Row Level Security restricts every table to auth.uid().
--  * Cross-row ownership is enforced with composite foreign keys (id, user_id) so a row can never
--    reference another user's parent record.
--  * Money is bigint minor units (never float). The ledger is append-only (trigger + no UPDATE/DELETE policy).
--  * Timestamps are timestamptz (UTC). Calendar days are evaluated in the user's IANA timezone,
--    stored per occurrence so a later timezone change never moves history.

-- ============================================================ helpers
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

create or replace function public.forbid_mutation() returns trigger
language plpgsql as $$
begin
  raise exception '% is append-only: % is not allowed. Record a reversing entry instead.', tg_table_name, tg_op
    using errcode = 'restrict_violation';
end $$;

-- ============================================================ profiles
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 60),
  email text not null default '' check (char_length(email) <= 254),
  timezone text not null default 'UTC' check (char_length(timezone) between 1 and 64),
  default_currency char(3) not null default 'KES',
  week_start smallint not null default 1 check (week_start in (0, 1, 6)),
  date_format text not null default 'DMY' check (date_format in ('DMY', 'MDY', 'YMD')),
  time_format text not null default '24h' check (time_format in ('12h', '24h')),
  theme text not null default 'system' check (theme in ('light', 'dark', 'system')),
  widget_size text not null default 'medium' check (widget_size in ('small', 'medium', 'large')),
  reminders_enabled boolean not null default true,
  default_reminder_minutes integer not null default 10 check (default_reminder_minutes between 0 and 10080),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated before update on public.profiles for each row execute function public.set_updated_at();

-- ============================================================ goals
create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('financial', 'personal')),
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  category text not null default 'General',
  priority text not null default 'medium' check (priority in ('critical', 'high', 'medium', 'low')),
  deadline date,
  status text not null default 'active' check (status in ('active', 'paused', 'completed', 'archived')),
  icon text not null default 'target',
  completed_at timestamptz,
  last_selected_at timestamptz,
  -- financial
  currency char(3),
  target_minor bigint check (target_minor is null or target_minor > 0),
  pinned boolean not null default false,
  -- personal
  measurement text check (measurement in ('milestone', 'quantity', 'duration', 'completion')),
  target_value integer check (target_value is null or target_value > 0),
  unit text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  constraint goals_financial_shape check (kind <> 'financial' or (currency is not null and target_minor is not null)),
  constraint goals_personal_shape check (kind <> 'personal' or measurement is not null),
  constraint goals_pin_only_active check (not pinned or status = 'active')
);
create index goals_user_status_idx on public.goals (user_id, kind, status);
-- At most one pinned financial goal per user.
create unique index goals_one_pin_per_user on public.goals (user_id) where pinned;
create trigger goals_updated before update on public.goals for each row execute function public.set_updated_at();

create table public.goal_milestones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  goal_id uuid not null,
  title text not null check (char_length(title) between 1 and 120),
  position integer not null default 0,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (goal_id, user_id) references public.goals (id, user_id) on delete cascade
);
create index goal_milestones_goal_idx on public.goal_milestones (goal_id, position);

-- ============================================================ activities
create table public.activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  location text not null default '' check (char_length(location) <= 120),
  priority text not null default 'medium' check (priority in ('critical', 'high', 'medium', 'low')),
  required boolean not null default true,
  goal_id uuid,
  reminder_minutes integer check (reminder_minutes is null or reminder_minutes between 0 and 10080),
  timezone text not null check (char_length(timezone) between 1 and 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (goal_id, user_id) references public.goals (id, user_id) on delete set null (goal_id)
);
create index activities_user_idx on public.activities (user_id);
create trigger activities_updated before update on public.activities for each row execute function public.set_updated_at();

create table public.activity_series (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  activity_id uuid not null,
  start_date date not null,
  start_time time not null,
  end_time time,
  freq text not null default 'none' check (freq in ('none', 'daily', 'weekly', 'monthly')),
  interval_n integer not null default 1 check (interval_n between 1 and 365),
  weekdays smallint[] not null default '{}' check (weekdays <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  until_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (activity_id, user_id) references public.activities (id, user_id) on delete cascade,
  constraint series_end_after_start check (end_time is null or end_time > start_time)
);
create index activity_series_activity_idx on public.activity_series (activity_id);
create trigger series_updated before update on public.activity_series for each row execute function public.set_updated_at();

-- Occurrences carry SNAPSHOTS of the fields that matter so editing a series later never rewrites history.
create table public.activity_occurrences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  activity_id uuid not null,
  series_id uuid,
  source_date date,
  occurrence_date date not null,
  start_time time not null,
  end_time time,
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '',
  location text not null default '',
  priority text not null default 'medium' check (priority in ('critical', 'high', 'medium', 'low')),
  required boolean not null default true,
  goal_id uuid,
  reminder_minutes integer,
  timezone text not null,
  state text not null default 'scheduled' check (state in ('scheduled', 'completed', 'cancelled', 'rescheduled')),
  rescheduled_from_id uuid references public.activity_occurrences(id) on delete set null,
  rescheduled_to_id uuid references public.activity_occurrences(id) on delete set null,
  cancelled_at timestamptz,
  cancel_reason text,
  -- Deadline policy: end time if present, otherwise the end of the local day (set by trigger).
  deadline_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (activity_id, user_id) references public.activities (id, user_id) on delete cascade,
  foreign key (series_id, user_id) references public.activity_series (id, user_id) on delete cascade,
  constraint occ_end_after_start check (end_time is null or end_time > start_time),
  constraint occ_cancel_consistent check ((state = 'cancelled') = (cancelled_at is not null))
);
create unique index occ_one_per_slot on public.activity_occurrences (series_id, source_date) where source_date is not null;
create index occ_user_date_idx on public.activity_occurrences (user_id, occurrence_date);
create index occ_user_deadline_open_idx on public.activity_occurrences (user_id, deadline_at) where state = 'scheduled';

create or replace function public.occ_set_deadline() returns trigger
language plpgsql as $$
begin
  if new.end_time is not null then
    new.deadline_at := (new.occurrence_date + new.end_time) at time zone new.timezone;
  else
    new.deadline_at := ((new.occurrence_date + 1)::timestamp at time zone new.timezone) - interval '1 millisecond';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger occ_deadline before insert or update of occurrence_date, end_time, timezone
  on public.activity_occurrences for each row execute function public.occ_set_deadline();

create table public.activity_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  occurrence_id uuid not null,
  completed_at timestamptz not null default now(),
  method text not null check (method in ('manual', 'widget', 'correction')),
  note text check (note is null or char_length(note) <= 500),
  is_correction boolean not null default false,
  idempotency_key text,
  created_at timestamptz not null default now(),
  -- One completion per occurrence: duplicates are impossible, not just discouraged.
  unique (occurrence_id),
  foreign key (occurrence_id, user_id) references public.activity_occurrences (id, user_id) on delete cascade,
  constraint completion_correction_method check (is_correction = (method = 'correction'))
);
create unique index completions_idem_idx on public.activity_completions (user_id, idempotency_key) where idempotency_key is not null;

-- A completion after the deadline is only valid as an audited correction with a reason.
create or replace function public.completion_guard() returns trigger
language plpgsql as $$
declare occ public.activity_occurrences;
begin
  select * into occ from public.activity_occurrences where id = new.occurrence_id and user_id = new.user_id;
  if occ.state in ('cancelled', 'rescheduled') then
    raise exception 'Cannot complete a % activity', occ.state using errcode = 'check_violation';
  end if;
  if new.completed_at > occ.deadline_at and not new.is_correction then
    raise exception 'Deadline passed: record a correction instead' using errcode = 'check_violation';
  end if;
  if new.is_correction and coalesce(char_length(btrim(new.note)), 0) < 3 then
    raise exception 'A correction needs a reason' using errcode = 'check_violation';
  end if;
  update public.activity_occurrences set state = 'completed' where id = occ.id;
  return new;
end $$;
create trigger completion_guard_trg before insert on public.activity_completions for each row execute function public.completion_guard();

create or replace function public.completion_undo() returns trigger
language plpgsql as $$
begin
  update public.activity_occurrences set state = 'scheduled' where id = old.occurrence_id and state = 'completed';
  return old;
end $$;
create trigger completion_undo_trg after delete on public.activity_completions for each row execute function public.completion_undo();

-- ============================================================ ledgers (append-only)
create table public.financial_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  goal_id uuid not null,
  type text not null check (type in ('contribution', 'withdrawal', 'adjustment')),
  amount_minor bigint not null,
  tx_date date not null,
  description text not null default '' check (char_length(description) <= 300),
  reverses_id uuid references public.financial_transactions(id),
  idempotency_key text,
  created_at timestamptz not null default now(),
  foreign key (goal_id, user_id) references public.goals (id, user_id) on delete cascade,
  constraint tx_amount_sign check ((type = 'adjustment' and amount_minor <> 0) or (type <> 'adjustment' and amount_minor > 0))
);
create unique index tx_one_reversal on public.financial_transactions (reverses_id) where reverses_id is not null;
create unique index tx_idem_idx on public.financial_transactions (user_id, idempotency_key) where idempotency_key is not null;
create index tx_goal_idx on public.financial_transactions (goal_id, tx_date);
create trigger tx_append_only before update or delete on public.financial_transactions for each row execute function public.forbid_mutation();

create or replace function public.tx_goal_guard() returns trigger
language plpgsql as $$
declare g public.goals;
begin
  select * into g from public.goals where id = new.goal_id and user_id = new.user_id;
  if g.kind <> 'financial' then raise exception 'Transactions belong to financial goals only' using errcode = 'check_violation'; end if;
  if g.status = 'archived' then raise exception 'Goal is archived' using errcode = 'check_violation'; end if;
  return new;
end $$;
create trigger tx_goal_guard_trg before insert on public.financial_transactions for each row execute function public.tx_goal_guard();

create table public.progress_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  goal_id uuid not null,
  delta integer not null check (delta <> 0),
  entry_date date not null,
  note text not null default '' check (char_length(note) <= 300),
  occurrence_id uuid references public.activity_occurrences(id) on delete set null,
  reverses_id uuid references public.progress_entries(id),
  idempotency_key text,
  created_at timestamptz not null default now(),
  foreign key (goal_id, user_id) references public.goals (id, user_id) on delete cascade
);
create unique index progress_one_reversal on public.progress_entries (reverses_id) where reverses_id is not null;
create unique index progress_idem_idx on public.progress_entries (user_id, idempotency_key) where idempotency_key is not null;
create trigger progress_append_only before update or delete on public.progress_entries for each row execute function public.forbid_mutation();

-- ============================================================ consistency, reminders, audit
create table public.daily_consistency (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  status text not null check (status in ('green', 'red', 'pending', 'neutral', 'future')),
  required_total integer not null check (required_total >= 0),
  completed integer not null check (completed >= 0),
  missed integer not null check (missed >= 0),
  pending integer not null check (pending >= 0),
  items jsonb not null default '[]',
  reasons jsonb not null default '[]',
  engine_version integer not null,
  revision integer not null default 1 check (revision >= 1),
  evaluated_at timestamptz not null default now(),
  primary key (user_id, day)
);

create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  occurrence_id uuid not null,
  minutes_before integer not null check (minutes_before between 0 and 10080),
  fire_at timestamptz not null,
  fired_at timestamptz,
  channel text not null default 'in_app' check (channel in ('in_app', 'browser')),
  foreign key (occurrence_id, user_id) references public.activity_occurrences (id, user_id) on delete cascade,
  unique (occurrence_id, minutes_before, channel)
);
create index reminders_due_idx on public.reminders (user_id, fire_at) where fired_at is null;

create table public.audit_logs (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  at timestamptz not null default now(),
  action text not null,
  entity text not null,
  entity_id text not null,
  detail jsonb not null default '{}'
);
create index audit_user_at_idx on public.audit_logs (user_id, at desc);
create trigger audit_append_only before update or delete on public.audit_logs for each row execute function public.forbid_mutation();

-- ============================================================ derived helpers + atomic operations
create or replace function public.goal_net_minor(p_goal uuid) returns bigint
language sql stable as $$
  select coalesce(sum(case type when 'contribution' then amount_minor when 'withdrawal' then -amount_minor else amount_minor end), 0)::bigint
  from public.financial_transactions where goal_id = p_goal;
$$;

-- Idempotent completion. Retrying with the same key (or for an already-completed occurrence) returns the existing row.
create or replace function public.complete_occurrence(p_occurrence uuid, p_method text default 'manual', p_note text default null, p_key text default null, p_correction boolean default false)
returns public.activity_completions
language plpgsql security invoker as $$
declare existing public.activity_completions; created public.activity_completions;
begin
  select * into existing from public.activity_completions where occurrence_id = p_occurrence;
  if found then return existing; end if;
  if p_key is not null then
    select * into existing from public.activity_completions where idempotency_key = p_key and user_id = auth.uid();
    if found then return existing; end if;
  end if;
  insert into public.activity_completions (user_id, occurrence_id, method, note, is_correction, idempotency_key)
  values (auth.uid(), p_occurrence, case when p_correction then 'correction' else p_method end, p_note, p_correction, p_key)
  returning * into created;
  insert into public.audit_logs (user_id, action, entity, entity_id, detail)
  values (auth.uid(), case when p_correction then 'activity.completed_correction' else 'activity.completed' end, 'activity_occurrence', p_occurrence::text, jsonb_build_object('method', created.method));
  return created;
end $$;

-- Atomic, idempotent ledger write; the goal row lock serialises concurrent writers so balance checks are race-free.
create or replace function public.record_transaction(p_goal uuid, p_type text, p_amount bigint, p_date date, p_description text default '', p_key text default null)
returns public.financial_transactions
language plpgsql security invoker as $$
declare g public.goals; existing public.financial_transactions; created public.financial_transactions; net bigint;
begin
  if p_key is not null then
    select * into existing from public.financial_transactions where idempotency_key = p_key and user_id = auth.uid();
    if found then return existing; end if;
  end if;
  select * into g from public.goals where id = p_goal and user_id = auth.uid() for update;
  if not found then raise exception 'Goal not found' using errcode = 'no_data_found'; end if;
  net := public.goal_net_minor(p_goal);
  if p_type = 'withdrawal' and p_amount > net then
    raise exception 'Cannot withdraw more than the amount saved' using errcode = 'check_violation';
  end if;
  insert into public.financial_transactions (user_id, goal_id, type, amount_minor, tx_date, description, idempotency_key)
  values (auth.uid(), p_goal, p_type, p_amount, p_date, coalesce(p_description, ''), p_key)
  returning * into created;
  net := public.goal_net_minor(p_goal);
  if net >= g.target_minor and g.status = 'active' then
    update public.goals set status = 'completed', completed_at = now(), pinned = false where id = p_goal;
  elsif net < g.target_minor and g.status = 'completed' then
    update public.goals set status = 'active', completed_at = null where id = p_goal;
  end if;
  insert into public.audit_logs (user_id, action, entity, entity_id, detail)
  values (auth.uid(), 'transaction.recorded', 'financial_transaction', created.id::text, jsonb_build_object('type', p_type, 'amount_minor', p_amount));
  return created;
end $$;

-- ============================================================ new-user profile
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, coalesce(new.email, '')) on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ============================================================ Row Level Security
do $$
declare t text;
begin
  foreach t in array array['profiles','goals','goal_milestones','activities','activity_series','activity_occurrences','activity_completions','financial_transactions','progress_entries','daily_consistency','reminders','audit_logs']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

create policy profiles_select on public.profiles for select using (id = auth.uid());
create policy profiles_insert on public.profiles for insert with check (id = auth.uid());
create policy profiles_update on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
create policy profiles_delete on public.profiles for delete using (id = auth.uid());

-- Full CRUD, owner only.
do $$
declare t text;
begin
  foreach t in array array['goals','goal_milestones','activities','activity_series','activity_occurrences','activity_completions','daily_consistency','reminders']
  loop
    execute format('create policy %1$s_select on public.%1$I for select using (user_id = auth.uid())', t);
    execute format('create policy %1$s_insert on public.%1$I for insert with check (user_id = auth.uid())', t);
    execute format('create policy %1$s_update on public.%1$I for update using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
    execute format('create policy %1$s_delete on public.%1$I for delete using (user_id = auth.uid())', t);
  end loop;
end $$;

-- Append-only tables: read + insert only. No UPDATE/DELETE policy exists, and triggers forbid it as well.
do $$
declare t text;
begin
  foreach t in array array['financial_transactions','progress_entries','audit_logs']
  loop
    execute format('create policy %1$s_select on public.%1$I for select using (user_id = auth.uid())', t);
    execute format('create policy %1$s_insert on public.%1$I for insert with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- Table privileges for Supabase's API roles (RLS is the real gate). `anon` gets nothing.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant usage on schema public to authenticated;
    grant select, insert, update, delete on all tables in schema public to authenticated;
    grant usage, select on all sequences in schema public to authenticated;
    grant execute on all functions in schema public to authenticated;
    -- Append-only ledgers: the API role cannot even attempt UPDATE/DELETE (triggers also stop everyone else).
    revoke update, delete on public.financial_transactions, public.progress_entries, public.audit_logs from authenticated;
  end if;
end $$;
