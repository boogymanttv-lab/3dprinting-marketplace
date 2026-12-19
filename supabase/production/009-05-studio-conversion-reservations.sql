-- Foundation only. No conversion is dispatched or enabled by this migration.
begin;
set local lock_timeout='3s';
do $$ begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm' then
    raise exception 'Unexpected project';
  end if;
  if to_regclass('public.studio_operations') is null or to_regclass('public.studio_provider_settings') is null then
    raise exception 'Studio migrations required';
  end if;
end $$;
create table public.studio_conversion_reservations (
  original_operation_id uuid not null references public.studio_operations(id),
  operation_id uuid primary key references public.studio_operations(id),
  format text not null check(format='blend'),
  reserved_credits integer not null check(reserved_credits=1),
  created_at timestamptz not null default now(),
  unique(original_operation_id,format)
);
alter table public.studio_conversion_reservations enable row level security;
revoke all on public.studio_conversion_reservations from public,anon,authenticated;
grant select on public.studio_conversion_reservations to service_role;
-- The service must authenticate the caller before invoking this function.
-- The operation participates in the existing budget and concurrency accounting.
create function public.studio_reserve_blend(p_owner uuid,p_original uuid,p_key uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare cfg public.studio_provider_settings; original public.studio_operations;
  existing uuid; result uuid; reserve_cost integer; used bigint; daily bigint; monthly bigint; active bigint; n bigint;
begin
  select * into cfg from public.studio_provider_settings where provider='meshy' for update;
  if cfg.provider is null or not cfg.enabled or coalesce(cfg.credit_unit_cost_micros,0)<=0 then
    raise exception 'studio_disabled';
  end if;
  select * into original from public.studio_operations
    where id=p_original and owner_id=p_owner and state='succeeded' and deleted_at is null
      and provider_task is not null and generation_options is not null;
  if not found or coalesce(original.result_sizes->>'provider_expires_at','') !~ '^[0-9]{10,16}$' then
    raise exception 'studio_not_found';
  end if;
  if (original.result_sizes->>'provider_expires_at')::bigint <= (extract(epoch from now())*1000)::bigint then
    raise exception 'studio_expired';
  end if;
  select operation_id into existing from public.studio_conversion_reservations
    where original_operation_id=p_original and format='blend';
  if found then return existing; end if;
  if exists(select 1 from public.studio_operations where owner_id=p_owner and request_key=p_key)
    or exists(select 1 from public.studio_purchases where owner_id=p_owner and request_key=p_key) then
    raise exception 'studio_conflict';
  end if;
  reserve_cost:=ceil(cfg.credit_unit_cost_micros/10000.0)::integer;
  with entries as (
    select reserved_cents as cost,created_at from public.studio_purchases where state<>'expired'
    union all
    select greatest(coalesce(o.reserved_cents,o.cost_cents,0),ceil(coalesce(o.actual_cost_micros,0)/10000.0)::bigint),o.created_at
    from public.studio_operations o where o.provider='meshy'
      and not exists(select 1 from public.studio_purchases p where p.operation_id=o.id)
  ) select coalesce(sum(cost),0),
      coalesce(sum(cost) filter(where created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC'),0),
      coalesce(sum(cost) filter(where created_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC'),0)
    into used,daily,monthly from entries;
  select (select count(*) from public.studio_purchases where state in ('checkout_pending','paid','dispatching','running','review'))
    + (select count(*) from public.studio_operations o where o.provider='meshy' and o.state in ('reserved','running')
      and not exists(select 1 from public.studio_purchases p where p.operation_id=o.id)) into active;
  select (select count(*) from public.studio_purchases where owner_id=p_owner and state<>'expired'
      and created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC')
    + (select count(*) from public.studio_operations o where o.owner_id=p_owner
      and o.created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC'
      and not exists(select 1 from public.studio_purchases p where p.operation_id=o.id)) into n;
  if reserve_cost<=0 or used+reserve_cost>cfg.budget_cents or daily+reserve_cost>cfg.daily_cents or monthly+reserve_cost>cfg.monthly_cents
    or active>=cfg.max_concurrent or n>=cfg.user_daily_limit then raise exception 'studio_budget'; end if;
  insert into public.studio_operations(owner_id,project_id,provider,request_key,state,cost_cents,reserved_cents,credit_unit_cost_micros)
    values(p_owner,original.project_id,'meshy',p_key,'reserved',reserve_cost,reserve_cost,cfg.credit_unit_cost_micros) returning id into result;
  insert into public.studio_conversion_reservations(original_operation_id,operation_id,format,reserved_credits)
    values(p_original,result,'blend',1);
  return result;
end $$;
revoke all on function public.studio_reserve_blend(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.studio_reserve_blend(uuid,uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;