-- Preserve financial history; release only confirmed zero-consumption failures.
begin;
set local lock_timeout='3s';
do $$ begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm' then
    raise exception 'Unexpected project';
  end if;
end $$;

alter table public.studio_operations
  add column provider_error_code text check(provider_error_code ~ '^[a-z][a-z0-9_]{0,63}$'),
  add column provider_error_type text check(provider_error_type ~ '^[a-z][a-z0-9_]{0,63}$');

-- These four task IDs were independently confirmed by read-only provider GET.
update public.studio_operations o
set provider_error_code='provider_content_refused'
where md5(o.id::text||':'||o.provider_task) in ('8e4fbf88ca5c2db07e84aac4aca7aa76','f452d56547257a83cfac6d2c99975c46','1847a3c8f5f9c7a69ab05219351f8257','27703db8cb29b2262fb1c7d9fcf14fc9') and o.state='failed' and o.provider_status='FAILED'
  and o.consumed_credits=0 and o.actual_cost_micros=0;
do $$ begin
  if (select count(*) from public.studio_operations where provider_error_code='provider_content_refused')<>4 then
    raise exception 'Historical refusal evidence changed';
  end if;
end $$;

create function public.studio_budget_cost(p_state text,p_status text,p_credits integer,p_actual bigint,p_reserved integer,p_cost integer)
returns bigint language sql immutable set search_path=pg_catalog,public as $$
  select case when p_state='failed' and p_status in ('FAILED','CANCELED')
    and p_credits=0 and p_actual=0 then 0::bigint
    else greatest(coalesce(p_reserved,p_cost,0),ceil(coalesce(p_actual,0)/10000.0)::bigint) end
$$;
revoke all on function public.studio_budget_cost(text,text,integer,bigint,integer,integer) from public,anon,authenticated;
grant execute on function public.studio_budget_cost(text,text,integer,bigint,integer,integer) to service_role;

-- Preserve each existing function's locking, permissions and other business rules.
-- Abort the transaction if the deployed definition differs from the reviewed form.
do $$
declare sig text; f regprocedure; def text; needle text; replacement text;
  purchase_needle text := $n$select reserved_cents as cost,created_at from public.studio_purchases where state<>'expired'$n$;
  purchase_replacement text := $r$select case when sp.state='failed' and exists(
    select 1 from public.studio_operations x where x.id=sp.operation_id and x.state='failed'
      and x.provider_status in ('FAILED','CANCELED') and x.consumed_credits=0 and x.actual_cost_micros=0
    ) then 0 else sp.reserved_cents end as cost,sp.created_at from public.studio_purchases sp where sp.state<>'expired'$r$;
begin
  needle:='greatest(coalesce(o.reserved_cents,o.cost_cents,0),ceil(coalesce(o.actual_cost_micros,0)/10000.0)::bigint)';
  replacement:='public.studio_budget_cost(o.state,o.provider_status,o.consumed_credits,o.actual_cost_micros,o.reserved_cents,o.cost_cents)';
  foreach sig in array array[
    'public.studio_purchase_reserve(uuid,uuid,uuid,text,text[])',
    'public.studio_admin_reserve(uuid,uuid,uuid,text,text[])',
    'public.studio_privilege_reserve(uuid,uuid,uuid,text,text[])',
    'public.studio_reserve_blend(uuid,uuid,uuid)'
  ] loop
    f:=to_regprocedure(sig);
    if f is null and sig='public.studio_reserve_blend(uuid,uuid,uuid)' then continue; end if;
    if f is null then raise exception 'Missing function %',sig; end if;
    def:=pg_get_functiondef(f);
    if (length(def)-length(replace(def,needle,'')))/length(needle)<>1
      or (length(def)-length(replace(def,purchase_needle,'')))/length(purchase_needle)<>1 then
      raise exception 'Unexpected budget definition %',sig;
    end if;
    def:=replace(replace(def,needle,replacement),purchase_needle,purchase_replacement);
    execute def;
  end loop;
  f:=to_regprocedure('public.studio_usage_summary()');
  if f is null then raise exception 'Missing usage summary'; end if;
  def:=pg_get_functiondef(f);
  needle:='coalesce(sum(coalesce(reserved_cents,cost_cents,0)),0)';
  if (length(def)-length(replace(def,needle,'')))/length(needle)<>1 then raise exception 'Unexpected usage summary'; end if;
  execute replace(def,needle,'coalesce(sum(public.studio_budget_cost(state,provider_status,consumed_credits,actual_cost_micros,reserved_cents,cost_cents)),0)');
end $$;
notify pgrst,'reload schema';
commit;
