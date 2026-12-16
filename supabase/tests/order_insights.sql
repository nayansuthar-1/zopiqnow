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
create table public.service_areas (id text primary key, name text);
create table public.restaurants (id text primary key, service_area_id text);
create table public.orders (
  id text primary key, restaurant_id text, status text, status_reason text,
  ready_by timestamptz, created_at timestamptz
);
create table public.deliveries (order_id text, picked_up_at timestamptz, delivered_at timestamptz);
create function public.assert_admin() returns void language plpgsql as $$
begin
  if current_setting('test.admin', true) is distinct from 'true' then
    raise exception 'Admin only.' using errcode = 'P0001';
  end if;
end $$;
\ir ../migrations/0174_where_orders_fall_away_and_when_they_arrive.sql

insert into public.service_areas values ('a', 'Town A'), ('b', 'Town B'), ('quiet', 'Quiet town');
insert into public.restaurants values ('r1', 'a'), ('r2', 'b');
insert into public.orders values
  ('delivered', 'r1', 'delivered', null, null,
    ((now() at time zone 'Asia/Kolkata')::date - 1 + time '00:15') at time zone 'Asia/Kolkata'),
  ('cancel-after-accept', 'r1', 'cancelled', '  Customer changed mind  ', now(), now() - interval '1 day'),
  ('cancel-after-pickup', 'r1', 'cancelled', 'Kitchen closed', null, now() - interval '1 day'),
  ('rejected', 'r1', 'rejected', '  ', null, now() - interval '1 day'),
  ('placed', 'r1', 'placed', null, null, now() - interval '1 day'),
  ('accepted', 'r1', 'accepted', null, null, now() - interval '1 day'),
  ('old', 'r1', 'delivered', null, null, now() - interval '8 days'),
  ('future', 'r1', 'delivered', null, null, now() + interval '1 day'),
  ('town-b', 'r2', 'delivered', null, null, now() - interval '1 day');
-- A released/reclaimed job can have more than one delivery row. It must still
-- be one order in the funnel, including a cancellation after collection.
insert into public.deliveries values
  ('cancel-after-pickup', now(), null), ('cancel-after-pickup', now(), null);

set local test.admin = 'true';
do $$ declare r jsonb; f jsonb; n bigint; begin
  r := public.admin_order_insights(7, 'a'); f := r->'funnel';
  assert (f->>'placed')::integer = 6 and (f->>'accepted')::integer = 4
    and (f->>'picked_up')::integer = 2 and (f->>'delivered')::integer = 1,
    'evidence-based cumulative stages, no delivery join duplication';
  assert (f->>'cancelled')::integer = 2 and (f->>'rejected')::integer = 1
    and (f->>'open_orders')::integer = 2, 'outcome accounting';
  assert jsonb_array_length(r->'demand') = 168, 'quiet hours remain in the 7x24 grid';
  select sum((v->>'orders')::integer) into n from jsonb_array_elements(r->'demand') v;
  assert n = 6, 'every placed order, including cancelled, contributes once to demand';
  assert exists (select 1 from jsonb_array_elements(r->'demand') v
    where (v->>'hour')::integer = 0 and (v->>'orders')::integer >= 1),
    '00:15 IST is in the midnight bucket, not the previous UTC evening';
  assert exists (select 1 from jsonb_array_elements(r->'reasons') v
    where v->>'reason' = 'Customer changed mind' and (v->>'share')::numeric = 50),
    'trimmed reasons and denominator within outcome';
  assert exists (select 1 from jsonb_array_elements(r->'reasons') v
    where v->>'reason' = 'No reason recorded' and (v->>'share')::numeric = 100),
    'blank reasons are explicit, with rejection share independent of cancellation';
  assert (public.admin_order_insights(30, 'a')->'funnel'->>'placed')::integer = 7,
    'date windows include older orders without future orders';
  assert (public.admin_order_insights(90, null)->'funnel'->>'placed')::integer = 8,
    'all-town totals';
  r := public.admin_order_insights(7, 'quiet');
  assert (r->'funnel'->>'placed')::integer = 0 and r->'reasons' = '[]'::jsonb
    and jsonb_array_length(r->'demand') = 168, 'quiet town has honest zero states';
  begin
    perform public.admin_order_insights(365);
    raise exception 'Accepted an invalid period.';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'Choose 7, 30 or 90 days.' then raise; end if;
  end;
  begin
    perform public.admin_order_insights(7, 'not-a-town');
    raise exception 'Accepted an invalid town.';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'Choose a known service area.' then raise; end if;
  end;
end $$;

set local role authenticated;
set local test.admin = 'false';
do $$ begin
  begin
    perform public.admin_order_insights();
    raise exception 'A customer read diagnostics.';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'Admin only.' then raise; end if;
  end;
end $$;
set local test.admin = 'true';
do $$ begin
  assert (public.admin_order_insights(7)->'funnel'->>'placed')::integer = 7, 'admin RPC access';
  begin
    perform * from public.orders;
    raise exception 'The report granted direct order access.';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
set local role anon;
do $$ begin
  begin
    perform public.admin_order_insights();
    raise exception 'Anonymous diagnostic read.';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
rollback;
\echo 'Order insights: all assertions passed; fixtures rolled back.'
