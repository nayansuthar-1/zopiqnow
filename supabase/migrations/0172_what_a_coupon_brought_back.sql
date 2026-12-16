-- T3-3: campaign performance, derived from the redemption ledger on every read.
-- No table policy or write path changes. Existing coupon limits and lifetime
-- usage figures keep their meaning; this is a separate, bounded report.
--
-- GMV follows admin_platform_stats: the final total on delivered orders.
-- Spend is the discount captured by the ledger, including waived delivery.
-- This is a spend-to-GMV ratio, not profit or evidence of incremental sales.
-- A new customer has their first delivered order on this code in this window.
-- Earlier orders are checked across ALL time and ALL restaurants; cancelled
-- attempts do not make someone a returning customer. Ties use the order id.
create or replace function public.admin_coupon_performance(p_days integer default 30)
returns table (
  code text,
  restaurant_name text,
  funded_by text,
  redemptions bigint,
  delivered bigint,
  open_orders bigint,
  stopped bigint,
  discount_given bigint,
  gmv bigint,
  new_customers bigint,
  returning_customers bigint,
  discount_to_gmv numeric
)
language plpgsql
stable security definer
set search_path to 'public'
as $fn$
begin
  perform public.assert_admin();

  if p_days is null or p_days not in (0, 7, 30, 90) then
    raise exception 'Choose 7, 30, 90 days or all time.' using errcode = 'P0001';
  end if;

  return query
    with uses as (
      select cr.coupon_code, cr.discount, o.id, o.user_id, o.status,
             o.total, o.created_at
        from public.coupon_redemptions cr
        join public.orders o on o.id = cr.order_id
       where (p_days = 0 or cr.created_at >= now() - make_interval(days => p_days))
         and cr.created_at <= now()
    ), buyers as (
      -- One row per customer per campaign, so repeated uses do not count a
      -- customer twice or call the same customer both new and returning.
      select distinct on (u.coupon_code, u.user_id)
             u.coupon_code, u.user_id, u.id, u.created_at
        from uses u
       where u.status = 'delivered'
       order by u.coupon_code, u.user_id, u.created_at, u.id
    ), acquisition as (
      select b.coupon_code,
             count(*) as customers,
             count(*) filter (where not exists (
               select 1 from public.orders prior
                where prior.user_id = b.user_id
                  and prior.status = 'delivered'
                  and (prior.created_at, prior.id) < (b.created_at, b.id)
             )) as newcomers
        from buyers b
       group by b.coupon_code
    ), totals as (
      select u.coupon_code,
             count(*) as uses,
             count(*) filter (where u.status = 'delivered') as finished,
             count(*) filter (where u.status not in ('delivered', 'cancelled', 'rejected')) as pending,
             count(*) filter (where u.status in ('cancelled', 'rejected')) as abandoned,
             coalesce(sum(u.discount) filter (where u.status = 'delivered'), 0)::bigint as spend,
             coalesce(sum(u.total) filter (where u.status = 'delivered'), 0)::bigint as sales
        from uses u
       group by u.coupon_code
    )
    select c.code, r.name, c.funded_by,
           coalesce(t.uses, 0), coalesce(t.finished, 0),
           coalesce(t.pending, 0), coalesce(t.abandoned, 0),
           coalesce(t.spend, 0), coalesce(t.sales, 0),
           coalesce(a.newcomers, 0), coalesce(a.customers - a.newcomers, 0),
           round(t.spend * 100.0 / nullif(t.sales, 0), 2)
      from public.coupons c
      left join public.restaurants r on r.id = c.restaurant_id
      left join totals t on t.coupon_code = c.code
      left join acquisition a on a.coupon_code = c.code
     order by coalesce(t.spend, 0) desc, c.code;
end;
$fn$;

revoke all on function public.admin_coupon_performance(integer) from public, anon, authenticated;
grant execute on function public.admin_coupon_performance(integer) to authenticated;

comment on function public.admin_coupon_performance(integer) is
  'T3-3: coupon uses by status, delivered spend including waived delivery, delivered GMV, unique new/returning customers and spend/GMV percent. Rolling 7/30/90 days or 0 for all time. Admin only; no stored rollup.';
