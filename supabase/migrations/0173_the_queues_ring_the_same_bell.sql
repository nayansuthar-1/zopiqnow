-- T4-8. Counts and a small preview, never a second action path. The shell
-- shares 0156's empty private ops broadcast with the live board. No table read
-- policies and no row payloads are added.
create or replace function public.admin_attention()
returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $fn$
declare v_result jsonb;
begin
  perform public.assert_admin();
  with waiting_refunds as (
    -- Same stalled conditions as 0149, plus requests waiting for approval.
    select r.id, r.order_id, r.amount, r.status, r.created_at
      from public.refunds r
     where r.status in ('requested', 'failed')
        or (r.status = 'approved' and r.expected_by < current_date)
        or (r.status = 'processing' and r.gateway_sent_at < now() - interval '30 minutes')
  ), waiting_tickets as (
    select t.id, coalesce(t.order_id, t.gift_order_id) as order_id, t.created_at
      from public.support_tickets t where t.status = 'open'
  ), waiting_alerts as (
    select a.id, a.title, a.created_at
      from public.admin_alerts a where a.resolved_at is null
  ), preview as (
    select 'refund:' || r.id as id, 'refund' as kind,
           'Refund ' || r.order_id || ' · ₹' || r.amount || ' · ' || r.status as title,
           '/refunds?filter=open' as href, r.created_at, 0 as priority
      from waiting_refunds r
    union all
    select 'ticket:' || t.id, 'ticket',
           'Ticket #' || t.id || ' · ' || coalesce(t.order_id, 'Order unavailable'),
           '/support?filter=open', t.created_at, 1
      from waiting_tickets t
    union all
    select 'alert:' || a.id, 'alert', a.title,
           '/alerts', a.created_at, 2
      from waiting_alerts a
  ), counts as (
    select (select count(*) from waiting_alerts) as alerts,
           (select count(*) from waiting_tickets) as tickets,
           (select count(*) from waiting_refunds) as refunds
  )
  select jsonb_build_object(
    'alerts', c.alerts, 'tickets', c.tickets, 'refunds', c.refunds,
    'total', c.alerts + c.tickets + c.refunds,
    'items', coalesce((
      select jsonb_agg(to_jsonb(p) - 'priority' order by p.priority, p.created_at, p.id)
        from (select * from preview order by priority, created_at, id limit 8) p
    ), '[]'::jsonb)
  ) into v_result from counts c;
  return v_result;
end;
$fn$;
revoke all on function public.admin_attention() from public, anon, authenticated;
grant execute on function public.admin_attention() to authenticated;

-- Statement-level transition tables keep a batch update to one ring and a
-- no-op statement to no ring, exactly like the existing order triggers.
do $do$
declare v_table text; v_event text; v_transition text; v_name text;
begin
  foreach v_table in array array['admin_alerts', 'support_tickets', 'refunds'] loop
    foreach v_event in array array['insert', 'update', 'delete'] loop
      v_name := v_table || '_notify_ops_' || v_event;
      v_transition := case when v_event = 'delete' then 'old' else 'new' end;
      execute format('drop trigger if exists %I on public.%I', v_name, v_table);
      execute format(
        'create trigger %I after %s on public.%I referencing %s table as changed '
        'for each statement execute function public.notify_ops_board()',
        v_name, v_event, v_table, v_transition);
    end loop;
  end loop;
end;
$do$;
