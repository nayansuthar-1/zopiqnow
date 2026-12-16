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
create table public.orders (user_id text, status text, created_at timestamptz);
create function public.assert_admin() returns void language plpgsql as $$
begin
  if current_setting('test.admin', true) is distinct from 'true' then
    raise exception 'Admin only.' using errcode = 'P0001';
  end if;
end $$;
\ir ../migrations/0176_whether_customers_came_back.sql
set local test.admin = 'true';
do $$ declare r jsonb; begin
  r := public.admin_customer_cohorts(4);
  assert jsonb_array_length(r->'weekly') = 4 and r->'cohorts' = '[]'::jsonb, 'empty weeks are retained';
end $$;

insert into public.orders
select v.uid, v.status,
  (date_trunc('week', now() at time zone 'Asia/Kolkata') + make_interval(weeks => v.week_offset) + interval '1 minute') at time zone 'Asia/Kolkata'
from (values
  ('a', 'delivered', -2), ('a', 'delivered', -1), ('a', 'delivered', 0),
  ('b', 'delivered', -2),
  ('old', 'delivered', -10), ('old', 'delivered', 0),
  ('new', 'cancelled', -1), ('new', 'delivered', 0), ('new', 'delivered', 0),
  ('rejected', 'rejected', 0), ('future', 'delivered', 1)
) v(uid, status, week_offset);

do $$ declare r jsonb; c jsonb; w jsonb; begin
  r := public.admin_customer_cohorts(4);
  w := r->'weekly'->3;
  assert (w->>'customers')::integer = 3 and (w->>'new_customers')::integer = 1
    and (w->>'returning_customers')::integer = 2 and (w->>'partial')::boolean,
    'unique weekly customers, older history, cancelled attempts and current partial week';
  assert (r->'weekly'->0->>'customers')::integer = 0, 'quiet week is zero';
  assert jsonb_array_length(r->'cohorts') = 2, 'old and future first-order cohorts excluded';
  c := r->'cohorts'->1;
  assert (c->>'customers')::integer = 2 and (c->'retention'->0->>'percent')::numeric = 100,
    'cohort size and week zero';
  assert (c->'retention'->1->>'customers')::integer = 1 and (c->'retention'->1->>'percent')::numeric = 50,
    'one of two customers returned in the next week';
  assert (c->'retention'->2->>'percent')::numeric = 50 and (c->'retention'->2->>'partial')::boolean,
    'current week participation is explicitly incomplete';
  assert c->'retention'->3->'percent' = 'null'::jsonb and c->'retention'->3->'customers' = 'null'::jsonb,
    'future participation is unobserved, not zero';
  assert (r->'cohorts'->0->'retention'->0->>'customers')::integer = 1,
    'repeated orders by a newcomer do not inflate acquisition';
  assert jsonb_array_length(public.admin_customer_cohorts(8)->'weekly') = 8
    and jsonb_array_length(public.admin_customer_cohorts(12)->'weekly') = 12, 'supported windows';
  begin
    perform public.admin_customer_cohorts(52);
    raise exception 'Unbounded report accepted.';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'Choose 4, 8 or 12 weeks.' then raise; end if;
  end;
end $$;

set local role authenticated;
set local test.admin = 'false';
do $$ begin
  begin
    perform public.admin_customer_cohorts();
    raise exception 'Customer read cohorts.';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'Admin only.' then raise; end if;
  end;
end $$;
set local test.admin = 'true';
do $$ begin
  assert jsonb_array_length(public.admin_customer_cohorts()->'weekly') = 8, 'admin aggregate read';
  begin
    perform * from public.orders;
    raise exception 'Direct order access granted.';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
set local role anon;
do $$ begin
  begin
    perform public.admin_customer_cohorts();
    raise exception 'Anonymous cohort read.';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
rollback;
\echo 'Customer cohorts: all assertions passed; fixtures rolled back.'
