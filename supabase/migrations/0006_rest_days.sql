-- Declared rest days live in profiles.prefs -> 'restDays' (a JSON array of {date, reason, note, createdAt}), synced with the
-- rest of the profile preferences. The evening "day at risk" push must stay silent on a rest day: nothing is at risk.
-- Same signature as 0005, so the existing grants (server role only) are kept.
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
    and not exists (
      select 1
      from public.profiles p, jsonb_array_elements(case when jsonb_typeof(p.prefs -> 'restDays') = 'array' then p.prefs -> 'restDays' else '[]'::jsonb end) rd
      where p.id = p_user and rd ->> 'date' = p_day::text
    )
  order by o.deadline_at, o.start_time, o.title
$$;
