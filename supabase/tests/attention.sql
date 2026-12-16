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
create table public.admin_alerts (id bigint primary key, title text, created_at timestamptz default now(), resolved_at timestamptz);
create table public.support_tickets (id bigint primary key, order_id text, gift_order_id text, status text, created_at timestamptz default now());
create table public.refunds (id bigint primary key, order_id text, amount integer, status text, expected_by date, gateway_sent_at timestamptz, created_at timestamptz default now());
create table public.test_ops_rings (rang_at timestamptz default now());
create function public.assert_admin() returns void language plpgsql as $$
begin
  if current_setting('test.admin', true) is distinct from 'true' then
    raise exception 'Admin only.' using errcode = 'P0001';
  end if;
end $$;
-- Same transition-table behaviour as 0156, without contacting Realtime.
create function public.notify_ops_board() returns trigger language plpgsql security definer as $$
begin
  if exists (select 1 from changed) then insert into public.test_ops_rings default values; end if;
  return null;
end $$;

\ir ../migrations/0173_the_queues_ring_the_same_bell.sql
set local test.admin = 'true';
do $$ declare r jsonb; begin
  r := public.admin_attention();
  assert (r->>'total')::integer = 0 and r->'items' = '[]'::jsonb, 'empty queues';
end $$;

insert into public.admin_alerts values (1, 'Old alert', now() - interval '3 days', null),
  (2, 'New alert', now(), null), (3, 'Resolved', now(), now());
insert into public.support_tickets (id, order_id, gift_order_id, status) values
  (1, 'FOOD', null, 'open'), (2, null, 'GIFT', 'open'), (3, 'CLOSED', null, 'resolved');
insert into public.refunds (id, order_id, amount, status, expected_by, gateway_sent_at) values
  (1, 'REQUEST', 10, 'requested', current_date, null),
  (2, 'FAILED', 20, 'failed', current_date, null),
  (3, 'OVERDUE', 30, 'approved', current_date - 1, null),
  (4, 'DUE-TODAY', 40, 'approved', current_date, null),
  (5, 'STUCK', 50, 'processing', current_date, now() - interval '31 minutes'),
  (6, 'RECENT', 60, 'processing', current_date, now() - interval '29 minutes'),
  (7, 'PAID', 70, 'paid', current_date - 1, null),
  (8, 'DECLINED', 80, 'declined', current_date - 1, null);

do $$ declare r jsonb; n integer; begin
  r := public.admin_attention();
  assert (r->>'alerts')::integer = 2 and (r->>'tickets')::integer = 2
    and (r->>'refunds')::integer = 4 and (r->>'total')::integer = 8,
    'open queues and existing refund thresholds';
  assert jsonb_array_length(r->'items') = 8, 'preview contains eight items';
  assert r->'items'->0->>'kind' = 'refund', 'refunds have priority';
  assert exists (select 1 from jsonb_array_elements(r->'items') e where e->>'title' like '%GIFT%'),
    'gift and food complaints share the queue';
  assert not exists (select 1 from jsonb_array_elements(r->'items') e where e->>'title' like '%DUE-TODAY%'),
    'approved refunds are not overdue on the promised day';

  select count(*) into n from public.test_ops_rings;
  update public.admin_alerts set title = 'No match' where false;
  assert (select count(*) from public.test_ops_rings) = n, 'no-op statement does not broadcast';
  update public.admin_alerts set title = 'Two rows' where id in (1, 2);
  assert (select count(*) from public.test_ops_rings) = n + 1, 'batch update broadcasts once';
  delete from public.support_tickets where id = 1;
  assert (select count(*) from public.test_ops_rings) = n + 2, 'deletion rings';
end $$;

insert into public.admin_alerts (id, title) select n, 'More alert ' || n from generate_series(10, 29) n;
do $$ declare r jsonb; begin
  r := public.admin_attention();
  assert (r->>'total')::integer = 27 and jsonb_array_length(r->'items') = 8,
    'preview cap does not truncate counts';
end $$;

set local role authenticated;
set local test.admin = 'false';
do $$ begin
  begin
    perform public.admin_attention();
    raise exception 'A customer read the queues.';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'Admin only.' then raise; end if;
  end;
end $$;
set local test.admin = 'true';
do $$ begin
  assert (public.admin_attention()->>'total')::integer = 27, 'admin RPC access';
  begin
    perform * from public.refunds;
    raise exception 'The report granted direct table access.';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
set local role anon;
do $$ begin
  begin
    perform public.admin_attention();
    raise exception 'Anonymous queue read.';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
rollback;
\echo 'Attention: all assertions passed; fixtures rolled back.'
