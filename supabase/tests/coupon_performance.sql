-- Run ONLY against a disposable, empty local database:
--   createdb zopiqnow_admin_test
--   psql -X -v ON_ERROR_STOP=1 -d zopiqnow_admin_test -f supabase/tests/coupon_performance.sql
-- The narrow fixture schema supplies the columns the report depends on; the
-- actual migration is included below. Everything, including roles, rolls back.
\set ON_ERROR_STOP on
select current_database() = 'zopiqnow_admin_test' as disposable \gset
\if :disposable
\else
  \echo 'Refusing: use the disposable database zopiqnow_admin_test.'
  \quit 1
\endif

begin;
do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;

create table public.restaurants (id text primary key, name text);
create table public.coupons (
  code text primary key, restaurant_id text references public.restaurants,
  funded_by text not null
);
create table public.orders (
  id text primary key, user_id text not null, status text not null,
  total integer not null, created_at timestamptz not null
);
create table public.coupon_redemptions (
  coupon_code text references public.coupons,
  order_id text unique references public.orders, discount integer not null,
  created_at timestamptz not null
);

-- Stub only the existing admin guard; test the new function's grants and that
-- it actually invokes the guard. The production guard itself is unchanged.
create function public.assert_admin() returns void language plpgsql as $$
begin
  if current_setting('test.admin', true) is distinct from 'true' then
    raise exception 'Admin only.' using errcode = 'P0001';
  end if;
end $$;

\ir ../migrations/0172_what_a_coupon_brought_back.sql

insert into public.restaurants values ('kitchen', 'Test kitchen');
insert into public.coupons values
  ('A', null, 'platform'), ('FREE', 'kitchen', 'restaurant'),
  ('ZERO', null, 'platform'), ('UNUSED', null, 'platform');

insert into public.orders values
  ('old-prior', 'old', 'delivered', 100, now() - interval '60 days'),
  ('loyal-old', 'loyal', 'delivered', 180, now() - interval '45 days'),
  ('new-first', 'new', 'delivered', 160, now() - interval '3 days'),
  ('new-repeat', 'new', 'delivered', 180, now() - interval '2 days'),
  ('old-repeat', 'old', 'delivered', 270, now() - interval '1 day'),
  ('loyal-repeat', 'loyal', 'delivered', 85, now() - interval '4 days'),
  ('boundary', 'border', 'delivered', 90, now() - interval '30 days'),
  ('outside', 'outside', 'delivered', 89, now() - interval '30 days 1 second'),
  ('tie-0', 'tie', 'delivered', 100, now() - interval '5 days'),
  ('tie-1', 'tie', 'delivered', 100, now() - interval '5 days'),
  ('cancelled', 'cancelled', 'cancelled', 1, now() - interval '1 day'),
  ('rejected', 'rejected', 'rejected', 1, now() - interval '1 day'),
  ('pending', 'pending', 'preparing', 1, now() - interval '1 day'),
  ('future', 'future', 'delivered', 10000, now() + interval '1 day'),
  ('free-cancel', 'ride', 'cancelled', 100, now() - interval '2 days'),
  ('free', 'ride', 'delivered', 250, now() - interval '1 day'),
  ('zero', 'zero', 'delivered', 0, now() - interval '1 day');

insert into public.coupon_redemptions
select v.code, o.id, v.discount, o.created_at
  from (values
    ('A', 'loyal-old', 20), ('A', 'new-first', 40),
    ('A', 'new-repeat', 20), ('A', 'old-repeat', 30),
    ('A', 'loyal-repeat', 15), ('A', 'boundary', 10),
    ('A', 'outside', 11), ('A', 'tie-1', 25),
    ('A', 'cancelled', 999), ('A', 'rejected', 999),
    ('A', 'pending', 800), ('A', 'future', 9999),
    ('FREE', 'free-cancel', 50), ('FREE', 'free', 50),
    ('ZERO', 'zero', 100)
  ) v(code, id, discount) join public.orders o on o.id = v.id;

set local test.admin = 'true';
do $$ declare r record; begin
  select * into strict r from public.admin_coupon_performance(30) where code = 'A';
  assert r.redemptions = 9 and r.delivered = 6 and r.open_orders = 1 and r.stopped = 2,
    'statuses, future exclusion and inclusive date boundary';
  assert r.discount_given = 140 and r.gmv = 885 and r.discount_to_gmv = 15.82,
    'only delivered money contributes, with a numeric percentage';
  assert r.new_customers = 2 and r.returning_customers = 3,
    'unique buyers, all-time prior history and deterministic timestamp ties';

  select * into strict r from public.admin_coupon_performance(7) where code = 'A';
  assert r.delivered = 5 and r.discount_given = 130 and r.gmv = 795,
    'changing the window excludes old redemptions';
  assert r.new_customers = 1 and r.returning_customers = 3,
    'a prior redemption outside the window is still returning';

  select * into strict r from public.admin_coupon_performance(0) where code = 'A';
  assert r.delivered = 8 and r.discount_given = 171 and r.gmv = 1154,
    'all time includes older uses but never future ones';
  assert r.new_customers = 4 and r.returning_customers = 2,
    'a repeat buyer is counted once per code, in one category';

  select * into strict r from public.admin_coupon_performance(90) where code = 'A';
  assert r.gmv = 1154, '90-day range';

  select * into strict r from public.admin_coupon_performance() where code = 'FREE';
  assert r.discount_given = 50 and r.gmv = 250 and r.discount_to_gmv = 20,
    'ledger spend includes free-delivery redemptions';
  assert r.restaurant_name = 'Test kitchen' and r.funded_by = 'restaurant',
    'funding and restaurant context are preserved';
  assert r.new_customers = 1 and r.returning_customers = 0,
    'a cancelled first attempt does not make a returning buyer';

  select * into strict r from public.admin_coupon_performance() where code = 'ZERO';
  assert r.discount_given = 100 and r.discount_to_gmv is null,
    'zero GMV has no ratio, rather than dividing by zero';

  select * into strict r from public.admin_coupon_performance() where code = 'UNUSED';
  assert r.redemptions = 0 and r.gmv = 0 and r.discount_given = 0
    and r.new_customers = 0 and r.returning_customers = 0
    and r.discount_to_gmv is null, 'unused campaigns remain visible as zeroes';

  begin
    perform public.admin_coupon_performance(365);
    raise exception 'An invalid range was accepted.';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'Choose 7, 30, 90 days or all time.' then raise; end if;
  end;
  begin
    perform public.admin_coupon_performance(null);
    raise exception 'A null range was accepted.';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'Choose 7, 30, 90 days or all time.' then raise; end if;
  end;
end $$;

set local role authenticated;
set local test.admin = 'false';
do $$ begin
  begin
    perform public.admin_coupon_performance();
    raise exception 'A customer read the report.';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'Admin only.' then raise; end if;
  end;
end $$;

set local test.admin = 'true';
do $$ begin
  assert (select count(*) from public.admin_coupon_performance()) = 4,
    'authenticated admin can execute through security definer';
  begin
    perform * from public.coupon_redemptions;
    raise exception 'The report granted table access.';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
set local role anon;
do $$ begin
  begin
    perform public.admin_coupon_performance();
    raise exception 'An anonymous caller executed the report.';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

rollback;
\echo 'Coupon performance: all assertions passed; fixtures rolled back.'
