-- T5-7. Delivered customers by placement week, Monday-Sunday in IST. Identity
-- never leaves this function: the browser receives aggregate counts only.
-- First participation is checked across all recorded delivered history, so
-- selecting four weeks does not turn an older customer into a new one.
create or replace function public.admin_customer_cohorts(p_weeks integer default 8)
returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $fn$
declare
  v_week date := date_trunc('week', now() at time zone 'Asia/Kolkata')::date;
  v_from date;
  v_result jsonb;
begin
  perform public.assert_admin();
  if p_weeks is null or p_weeks not in (4, 8, 12) then
    raise exception 'Choose 4, 8 or 12 weeks.' using errcode = 'P0001';
  end if;
  v_from := v_week - (p_weeks - 1) * 7;
  with delivered as (
    select o.user_id,
           date_trunc('week', o.created_at at time zone 'Asia/Kolkata')::date as week
      from public.orders o where o.status = 'delivered' and o.created_at <= now()
  ), first_week as (
    select user_id, min(week) as cohort_week from delivered group by user_id
  ), active as (
    select distinct user_id, week from delivered where week >= v_from
  ), weekly as (
    select w.start::date as week,
           count(a.user_id) as customers,
           count(a.user_id) filter (where f.cohort_week = w.start::date) as new_customers,
           count(a.user_id) filter (where f.cohort_week < w.start::date) as returning_customers,
           w.start::date = v_week as partial
      from generate_series(v_from::timestamp, v_week::timestamp, interval '7 days') w(start)
      left join active a on a.week = w.start::date
      left join first_week f on f.user_id = a.user_id
     group by w.start
  ), sizes as (
    select cohort_week, count(*) as customers from first_week
     where cohort_week >= v_from group by cohort_week
  ), participation as (
    select f.cohort_week, a.week, count(*) as customers
      from active a join first_week f on f.user_id = a.user_id
     where f.cohort_week >= v_from group by f.cohort_week, a.week
  ), cohorts as (
    select s.cohort_week, s.customers,
           (select jsonb_agg(jsonb_build_object(
             'offset', n.i,
             'customers', case when s.cohort_week + n.i * 7 <= v_week then coalesce(p.customers, 0) else null end,
             'percent', case when s.cohort_week + n.i * 7 <= v_week then round(coalesce(p.customers, 0) * 100.0 / s.customers, 1) else null end,
             'partial', s.cohort_week + n.i * 7 = v_week
           ) order by n.i)
              from generate_series(0, p_weeks - 1) n(i)
              left join participation p on p.cohort_week = s.cohort_week and p.week = s.cohort_week + n.i * 7
           ) as retention
      from sizes s
  )
  select jsonb_build_object(
    'weeks', p_weeks, 'current_week', v_week,
    'weekly', (select jsonb_agg(to_jsonb(w) order by w.week) from weekly w),
    'cohorts', coalesce((select jsonb_agg(to_jsonb(c) order by c.cohort_week desc) from cohorts c), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$fn$;
revoke all on function public.admin_customer_cohorts(integer) from public, anon, authenticated;
grant execute on function public.admin_customer_cohorts(integer) to authenticated;
