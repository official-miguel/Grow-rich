-- Columns and rules the cloud sync needs.

-- Goal history (created/completed/reopened/pinned …) is part of the goal.
alter table public.goals add column if not exists events jsonb not null default '[]';

-- Per-user preferences that have no dedicated column (widget behaviour).
alter table public.profiles add column if not exists prefs jsonb not null default '{}';

-- audit_logs.id is a database identity, so the app's own id travels in client_id to make inserts idempotent.
alter table public.audit_logs add column if not exists client_id text;
create unique index if not exists audit_client_id_idx on public.audit_logs (user_id, client_id);

-- Append-only tables still have to disappear when the owner deletes their account/profile (ON DELETE CASCADE
-- fires this trigger one level deeper than a direct DELETE, which stays forbidden).
create or replace function public.forbid_mutation() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception '% is append-only: % is not allowed. Record a reversing entry instead.', tg_table_name, tg_op
    using errcode = 'restrict_violation';
end $$;
