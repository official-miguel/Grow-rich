-- Supabase advisor fixes: pin search_path on every function; the signup trigger function must not be
-- callable through the REST API (/rest/v1/rpc/handle_new_user).
alter function public.set_updated_at() set search_path = public;
alter function public.forbid_mutation() set search_path = public;
alter function public.occ_set_deadline() set search_path = public;
alter function public.completion_guard() set search_path = public;
alter function public.completion_undo() set search_path = public;
alter function public.tx_goal_guard() set search_path = public;
alter function public.goal_net_minor(uuid) set search_path = public;
alter function public.complete_occurrence(uuid, text, text, text, boolean) set search_path = public;
alter function public.record_transaction(uuid, text, bigint, date, text, text) set search_path = public;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
