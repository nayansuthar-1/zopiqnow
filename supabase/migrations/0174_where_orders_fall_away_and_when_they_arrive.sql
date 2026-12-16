-- T5-1, T5-2, T5-5: one coherent, read-only diagnostic snapshot.
-- The cohort is orders PLACED in the rolling window. Later outcomes may still
-- change. There is no historical accept timestamp: ready_by proves an accept,
-- later states prove earlier stages, and delivery timestamps prove collection.
-- Missing evidence on legacy cancelled orders is not invented.
create or replace function public.admin_order_insights(
  p_days integer default 30,
  p_service_area_id text default null
) returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $fn$
declare v_area text := nullif(trim(p_service_area_id), ''); v_result jsonb;
begin
  perform public.assert_admin();
  if p_days is null or p_days not in (7, 30, 90) then
    raise exception 'Choose 7, 30 or 90 days.' using errcode = 'P0001';
  end if;
  if v_area is not null and not exists (select 1 from public.service_areas a where a.id = v_area) then
    raise exception 'Choose a known service area.' using errcode = 'P0001';
  end if;

  with cohort as (
    select o.id, o.status, o.ready_by, o.status_reason,
           o.created_at at time zone 'Asia/Kolkata' as placed_local,
           exists (select 1 from public.deliveries d where d.order_id = o.id
                    and (d.picked_up_at is not null or d.delivered_at is not null)) as collected
      from public.orders o
      left join public.restaurants r on r.id = o.restaurant_id
     where o.created_at >= now() - make_interval(days => p_days)
       and o.created_at <= now()
       and (v_area is null or r.service_area_id = v_area)
  ), progress as (
    select count(*) as placed,
           count(*) filter (where ready_by is not null or collected
             or status in ('accepted', 'preparing', 'ready_for_pickup', 'out_for_delivery', 'delivered')) as accepted,
           count(*) filter (where collected or status in ('out_for_delivery', 'delivered')) as picked_up,
           count(*) filter (where status = 'delivered') as delivered,
           count(*) filter (where status = 'cancelled') as cancelled,
           count(*) filter (where status = 'rejected') as rejected,
           count(*) filter (where status not in ('delivered', 'cancelled', 'rejected')) as open_orders
      from cohort
  ), reasons as (
    select c.status, coalesce(nullif(trim(c.status_reason), ''), 'No reason recorded') as reason,
           count(*) as orders
      from cohort c where c.status in ('cancelled', 'rejected')
     group by c.status, coalesce(nullif(trim(c.status_reason), ''), 'No reason recorded')
  ), reason_shares as (
    select rs.*, round(rs.orders * 100.0 / nullif(sum(rs.orders) over (partition by rs.status), 0), 2) as share
      from reasons rs
  ), demand as (
    select extract(isodow from placed_local)::integer as weekday,
           extract(hour from placed_local)::integer as hour, count(*) as orders
      from cohort group by 1, 2
  )
  select jsonb_build_object(
    'days', p_days,
    'service_area_id', v_area,
    'towns', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name) order by a.name)
                        from public.service_areas a), '[]'::jsonb),
    'funnel', (select to_jsonb(p) from progress p),
    'reasons', coalesce((select jsonb_agg(jsonb_build_object(
      'status', rs.status, 'reason', rs.reason, 'orders', rs.orders,
      'share', rs.share
    ) order by rs.orders desc, rs.status, rs.reason) from reason_shares rs), '[]'::jsonb),
    'demand', (select jsonb_agg(jsonb_build_object(
      'weekday', wd.n, 'hour', hr.n, 'orders', coalesce(d.orders, 0)) order by wd.n, hr.n)
      from generate_series(1, 7) wd(n) cross join generate_series(0, 23) hr(n)
      left join demand d on d.weekday = wd.n and d.hour = hr.n)
  ) into v_result;
  return v_result;
end;
$fn$;
revoke all on function public.admin_order_insights(integer, text) from public, anon, authenticated;
grant execute on function public.admin_order_insights(integer, text) to authenticated;
