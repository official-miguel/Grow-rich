-- One-off, applied to the "Hit life harder" project only (user-approved) BEFORE 0001_init.sql.
-- Removes an older, incompatible draft of this app's schema (9 empty tables, 2 profile rows, 1 neutral day).
-- Not part of the normal migration chain: a fresh project does not need it.
drop table if exists
  public.audit_logs, public.reminders, public.daily_consistency, public.goal_milestones,
  public.personal_goals, public.financial_transactions, public.financial_goals,
  public.activity_completions, public.activity_occurrences, public.activity_series, public.profiles
  cascade;
drop function if exists public.update_updated_at_column();
