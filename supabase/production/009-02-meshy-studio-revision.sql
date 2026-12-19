-- Additive, review and approve separately before Production. No generation is enabled.
begin;
set local lock_timeout='3s';
do $$ begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm' then
    raise exception 'Unexpected project';
  end if;
end $$;
alter table public.studio_provider_settings
  add column allowed_modes text[] not null default array['text','image'],
  add column allowed_models text[] not null default array['meshy-7.5'],
  add column user_daily_limit integer not null default 0 check(user_daily_limit between 0 and 1000),
  add column max_concurrent integer not null default 0 check(max_concurrent between 0 and 100);
alter table public.studio_projects add column archived_at timestamptz;
alter table public.studio_operations
  add column generation_options jsonb,
  add column reserved_cents integer check(reserved_cents>=0),
  add column result_files jsonb not null default '{}',
  add column consumed_credits integer check(consumed_credits>=0),
  add column deleted_at timestamptz,
  add column provider_status text check(provider_status in ('PENDING','IN_PROGRESS','SUCCEEDED','FAILED','CANCELED')),
  add column last_checked_at timestamptz,
  add column result_claimed_at timestamptz;
-- Existing paid operations retain their original semantics. All reservations, including
-- failed/ambiguous ones, count against the budget until reconciled by an operator.
create function public.studio_reserve_generation(p_owner uuid,p_project uuid,p_key uuid,p_options jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare cfg public.studio_provider_settings; existing public.studio_operations; p public.studio_projects;
  total bigint; daily bigint; monthly bigint; active bigint; user_count bigint; k uuid;
begin
  select * into cfg from public.studio_provider_settings where provider='meshy' for update;
  select * into existing from public.studio_operations where owner_id=p_owner and request_key=p_key;
  if found then
    if existing.project_id is distinct from p_project or existing.generation_options is distinct from p_options then raise exception 'studio_conflict'; end if;
    return jsonb_build_object('id',existing.id,'created',false);
  end if;
  select * into p from public.studio_projects where id=p_project and owner_id=p_owner;
  if not found or p.moderation='rejected' or p.mode not in ('text','image')
    or (p.mode='text' and (length(trim(p.description)) not between 1 and 800))
    or (p.mode='image' and (p.state<>'ready' or p.ext not in ('png','jpg','webp'))) then raise exception 'studio_not_found'; end if;
  if cfg.provider is null or not cfg.enabled or p.archived_at is not null or p_options is null or p_options->>'model' is null or (p.mode=any(cfg.allowed_modes)) is not true
    or (p_options->>'model'=any(cfg.allowed_models)) is not true or cfg.provider_cost_cents is null or cfg.provider_cost_cents<=0
    or cfg.user_daily_limit<=0 or cfg.max_concurrent<=0 or cfg.budget_cents<=0 or cfg.daily_cents<=0 or cfg.monthly_cents<=0
    or jsonb_typeof(p_options) is distinct from 'object' then raise exception 'studio_disabled'; end if;
  select coalesce(sum(coalesce(reserved_cents,cost_cents,0)),0),
    coalesce(sum(coalesce(reserved_cents,cost_cents,0)) filter(where created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC'),0),
    coalesce(sum(coalesce(reserved_cents,cost_cents,0)) filter(where created_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC'),0),
    count(*) filter(where state in ('reserved','running')),
    count(*) filter(where owner_id=p_owner and created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC')
    into total,daily,monthly,active,user_count from public.studio_operations where provider='meshy';
  if total+cfg.provider_cost_cents>cfg.budget_cents or daily+cfg.provider_cost_cents>cfg.daily_cents
    or monthly+cfg.provider_cost_cents>cfg.monthly_cents or active>=cfg.max_concurrent or user_count>=cfg.user_daily_limit
    then raise exception 'studio_budget'; end if;
  insert into public.studio_operations(owner_id,project_id,provider,request_key,state,generation_options,reserved_cents)
    values(p_owner,p_project,'meshy',p_key,'reserved',p_options,cfg.provider_cost_cents) returning id into k;
  return jsonb_build_object('id',k,'created',true);
end $$;
revoke all on function public.studio_reserve_generation(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.studio_reserve_generation(uuid,uuid,uuid,jsonb) to service_role;
-- Archive only projects with new generation records. Linked legacy files remain intact.
create function public.studio_archive_generation_project(p_owner uuid,p_project uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare paths jsonb; source_path text;
begin
  perform 1 from public.studio_provider_settings where provider='meshy' for update;
  if not exists(select 1 from public.studio_projects where id=p_project and owner_id=p_owner and archived_at is null)
    or not exists(select 1 from public.studio_operations where project_id=p_project and owner_id=p_owner and generation_options is not null)
    or exists(select 1 from public.studio_operations where project_id=p_project and owner_id=p_owner and state in ('reserved','running'))
    then raise exception 'studio_conflict'; end if;
  select coalesce(jsonb_agg(f.value),'[]') into paths
    from public.studio_operations o cross join lateral jsonb_each_text(o.result_files) f
    where o.project_id=p_project and o.owner_id=p_owner and o.generation_options is not null
      and f.value like 'studio/generated/'||p_owner||'/'||o.id||'/%';
  select path into source_path from public.studio_projects p where p.id=p_project and p.owner_id=p_owner
    and p.ext in ('png','jpg','webp') and not exists(select 1 from public.request_files f where f.studio_project_id=p.id or f.path=p.path);
  if source_path is not null then paths:=paths||jsonb_build_array(source_path); end if;
  update public.studio_projects set archived_at=now() where id=p_project and owner_id=p_owner;
  update public.studio_operations set deleted_at=now() where project_id=p_project and owner_id=p_owner and generation_options is not null;
  return paths;
end $$;
revoke all on function public.studio_archive_generation_project(uuid,uuid) from public,anon,authenticated;
grant execute on function public.studio_archive_generation_project(uuid,uuid) to service_role;
create function public.studio_usage_summary()
returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
  select jsonb_build_object(
    'counts',(select coalesce(jsonb_object_agg(state,n),'{}') from (select state,count(*) n from public.studio_operations group by state) q),
    'reserved_cents',coalesce(sum(coalesce(reserved_cents,cost_cents,0)),0),
    'consumed_credits',coalesce(sum(consumed_credits),0),
    'unknown',count(*) filter(where state='running' and provider_task is null))
  from public.studio_operations
$$;
revoke all on function public.studio_usage_summary() from public,anon,authenticated;
grant execute on function public.studio_usage_summary() to service_role;
notify pgrst,'reload schema';
commit;
