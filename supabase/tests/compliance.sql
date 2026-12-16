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
create table public.policy_acceptances (
  id uuid primary key, user_id uuid, version text, surface text,
  documents text[], accepted_at timestamptz
);
create table public.account_deletions (token text primary key, deleted_at timestamptz, orders_kept integer);
create function public.assert_admin() returns void language plpgsql as $$
begin
  if current_setting('test.admin', true) is distinct from 'true' then
    raise exception 'Admin only.' using errcode = 'P0001';
  end if;
end $$;
\ir ../migrations/0175_the_consent_and_closure_records_can_be_read.sql
set local test.admin = 'true';
do $$ declare r jsonb; begin
  r := public.admin_compliance();
  assert (r->>'total_count')::integer = 0 and r->'acceptances' = '[]'::jsonb
    and r->'closures' = '[]'::jsonb, 'empty records';
end $$;

insert into public.policy_acceptances
select md5(n::text)::uuid, md5('one-account')::uuid,
       case when n % 2 = 0 then '1.0' else '2.0' end,
       case when n % 2 = 0 then 'customer' else 'rider' end,
       array['terms', 'privacy-policy'], now() - make_interval(secs => n)
  from generate_series(1, 120) n;
insert into public.account_deletions values
  ('anonymous-receipt-old', now() - interval '2 days', 3),
  ('anonymous-receipt-new', now() - interval '1 day', 0);

do $$ declare r jsonb; begin
  r := public.admin_compliance();
  assert (r->>'acceptance_count')::integer = 120 and (r->>'closure_count')::integer = 2,
    'overview counts are records, not unique people';
  assert (r->>'total_count')::integer = 120 and jsonb_array_length(r->'acceptances') = 50,
    'default page of fifty with full total';
  assert r->'closures' = '[]'::jsonb, 'only selected evidence is returned';
  assert r->'acceptances'->0->>'id' = md5('1')::uuid::text, 'newest consent first';
  assert r->'acceptances'->0->'documents' = '["terms", "privacy-policy"]'::jsonb,
    'actual accepted documents are preserved';
  r := public.admin_compliance('consents', 'customer', 10, 10);
  assert (r->>'total_count')::integer = 60 and jsonb_array_length(r->'acceptances') = 10,
    'surface filter and pagination';
  assert r->'acceptances'->0->>'id' = md5('22')::uuid::text, 'offset applies after filtering';
  r := public.admin_compliance('consents', null, 10000, -1);
  assert jsonb_array_length(r->'acceptances') = 100, 'page bounds are enforced server-side';
  r := public.admin_compliance('consents', null, 50, 500);
  assert (r->>'total_count')::integer = 120 and r->'acceptances' = '[]'::jsonb,
    'empty out-of-range page retains the real total';
  r := public.admin_compliance('closures');
  assert (r->>'total_count')::integer = 2 and r->'acceptances' = '[]'::jsonb,
    'completed closures are a separate read';
  assert r->'closures'->0->>'token' = 'anonymous-receipt-new', 'newest completed closure first';
  assert (select count(*) from jsonb_object_keys(r->'closures'->0)) = 3,
    'only the opaque receipt, completion date and retained order count';
end $$;

do $$ begin
  begin
    perform public.admin_compliance('pending');
    raise exception 'Invented a pending queue.';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'Choose consent records or completed closures.' then raise; end if;
  end;
  begin
    perform public.admin_compliance('consents', 'unknown');
    raise exception 'Invalid app accepted.';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'Choose a known app or all apps.' then raise; end if;
  end;
end $$;
set local role authenticated;
set local test.admin = 'false';
do $$ begin
  begin
    perform public.admin_compliance();
    raise exception 'A customer read consent records.';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'Admin only.' then raise; end if;
  end;
end $$;
set local test.admin = 'true';
do $$ begin
  assert (public.admin_compliance()->>'closure_count')::integer = 2, 'admin RPC read';
  begin
    perform * from public.policy_acceptances;
    raise exception 'The report granted direct table access.';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
set local role anon;
do $$ begin
  begin
    perform public.admin_compliance();
    raise exception 'Anonymous compliance read.';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
rollback;
\echo 'Compliance: all assertions passed; fixtures rolled back.'
