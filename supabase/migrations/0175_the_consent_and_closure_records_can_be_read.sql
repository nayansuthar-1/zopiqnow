-- T3-4, corrected against the schema: account_deletions records COMPLETED
-- closures, not pending requests. No deadline, identity recovery, or deletion
-- action is invented here. Consent and closure evidence remains read-only.
create or replace function public.admin_compliance(
  p_kind text default 'consents',
  p_surface text default null,
  p_limit integer default 50,
  p_offset integer default 0
) returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $fn$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_result jsonb;
begin
  perform public.assert_admin();
  if p_kind is null or p_kind not in ('consents', 'closures') then
    raise exception 'Choose consent records or completed closures.' using errcode = 'P0001';
  end if;
  if p_surface is not null and p_surface not in ('customer', 'vendor', 'rider') then
    raise exception 'Choose a known app or all apps.' using errcode = 'P0001';
  end if;

  select jsonb_build_object(
    'acceptance_count', (select count(*) from public.policy_acceptances),
    'closure_count', (select count(*) from public.account_deletions),
    'total_count', case when p_kind = 'consents'
      then (select count(*) from public.policy_acceptances a where p_surface is null or a.surface = p_surface)
      else (select count(*) from public.account_deletions) end,
    'acceptances', case when p_kind = 'consents' then coalesce((
      select jsonb_agg(to_jsonb(a) order by a.accepted_at desc, a.id desc)
        from (select a.id, a.user_id, a.version, a.surface, a.documents, a.accepted_at
                from public.policy_acceptances a
               where p_surface is null or a.surface = p_surface
               order by a.accepted_at desc, a.id desc limit v_limit offset v_offset) a
    ), '[]'::jsonb) else '[]'::jsonb end,
    'closures', case when p_kind = 'closures' then coalesce((
      select jsonb_agg(to_jsonb(d) order by d.deleted_at desc, d.token)
        from (select d.token, d.deleted_at, d.orders_kept
                from public.account_deletions d
               order by d.deleted_at desc, d.token limit v_limit offset v_offset) d
    ), '[]'::jsonb) else '[]'::jsonb end
  ) into v_result;
  return v_result;
end;
$fn$;
revoke all on function public.admin_compliance(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_compliance(text, text, integer, integer) to authenticated;
