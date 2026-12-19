-- Additive Studio admin generation and direct image upload support. Separate approval required.
begin;
set local lock_timeout='3s';
do $$ begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm' then
    raise exception 'Unexpected project';
  end if;
  if to_regclass('public.studio_price_tiers') is null or to_regclass('public.studio_purchases') is null
    or to_regprocedure('public.studio_purchase_reserve(uuid,uuid,uuid,text,text[])') is null
    or to_regprocedure('public.studio_reserve_generation(uuid,uuid,uuid,jsonb)') is null then
    raise exception 'Studio migrations 009-01 through 009-03 required';
  end if;
end $$;
alter table public.studio_provider_settings add column credit_unit_cost_micros integer check(credit_unit_cost_micros>0);
alter table public.studio_operations
  add column administrative boolean not null default false,
  add column credit_unit_cost_micros integer check(credit_unit_cost_micros>0),
  add column actual_cost_micros bigint check(actual_cost_micros>=0),
  add column result_sizes jsonb not null default '{}',
  add column result_unavailable jsonb not null default '[]';
create or replace function public.studio_allocate(p_owner uuid,p_title text,p_description text,p_mode text,p_settings jsonb,p_ext text,p_bytes integer)
returns public.studio_projects language plpgsql security definer set search_path=pg_catalog,public as $$
declare v public.studio_projects; k uuid := gen_random_uuid(); n bigint; total bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text,0));
  select count(*),coalesce(sum(bytes),0) into n,total from public.studio_projects where owner_id=p_owner;
  if n>=50 or total+coalesce(p_bytes,0)>104857600 then raise exception 'studio_quota'; end if;
  if p_ext is not null and (p_ext not in ('stl','obj','3mf','step','stp','png','jpg','webp') or p_bytes not between 16 and 26214400
    or (p_ext in ('png','jpg','webp') and p_bytes>case when p_mode='image' then 20971520 else 5242880 end)) then raise exception 'studio_file'; end if;
  insert into public.studio_projects(id,owner_id,title,description,mode,settings,path,ext,bytes,state)
  values(k,p_owner,left(p_title,120),left(coalesce(p_description,''),2000),p_mode,coalesce(p_settings,'{}'),
    case when p_ext is not null then 'studio/'||p_owner||'/'||k||'.'||p_ext end,p_ext,coalesce(p_bytes,0),
    case when p_ext is null then 'draft' else 'pending' end) returning * into v;
  return v;
end $$;

create or replace function public.studio_purchase_reserve(p_owner uuid,p_project uuid,p_key uuid,p_tier text,p_formats text[])
returns public.studio_purchases language plpgsql security definer set search_path=pg_catalog,public as $$
declare cfg public.studio_provider_settings; t public.studio_price_tiers; p public.studio_projects;
  r public.studio_purchases; used bigint; daily bigint; monthly bigint; active bigint; n bigint; opts jsonb;
begin
  select * into cfg from public.studio_provider_settings where provider='meshy' for update;
  select * into r from public.studio_purchases where owner_id=p_owner and request_key=p_key;
  if found then
    if r.project_id<>p_project or r.tier<>p_tier or r.options->'formats'<>to_jsonb(p_formats) then raise exception 'studio_conflict'; end if;
    return r;
  end if;
  if exists(select 1 from public.studio_operations where owner_id=p_owner and request_key=p_key) then raise exception 'studio_conflict'; end if;
  select * into t from public.studio_price_tiers where tier=p_tier;
  select * into p from public.studio_projects where id=p_project and owner_id=p_owner and archived_at is null;
  if p.id is null or p.moderation='rejected' or p.mode not in ('text','image')
    or (p.mode='text' and (length(trim(p.description)) not between 1 and 800))
    or (p.mode='image' and (p.state<>'ready' or p.ext not in ('png','jpg','webp'))) then raise exception 'studio_project'; end if;
  if cfg.provider is null or not cfg.enabled or t.tier is null or not t.enabled or t.price_cents is null
    or t.cost_cents is null or t.max_credits is null or t.max_credits < (20 + (case when t.texture then 10 + (case when t.texture_resolution='8k' then 5 else 0 end) else 0 end) + (case when t.resolution='standard' then 0 else 5 end)) or (p.mode=any(cfg.allowed_modes)) is not true
    or (t.model=any(cfg.allowed_models)) is not true or cfg.user_daily_limit<=0 or cfg.max_concurrent<=0
    or cfg.budget_cents<=0 or cfg.daily_cents<=0 or cfg.monthly_cents<=0 then raise exception 'studio_disabled'; end if;
  if p_formats is null or cardinality(p_formats) not between 1 and 6 or not ('glb'=any(p_formats))
    or not (p_formats <@ array['glb','obj','fbx','stl','usdz','3mf']::text[])
    or cardinality(p_formats)<>(select count(distinct x) from unnest(p_formats) x) then raise exception 'studio_formats'; end if;
  -- Legacy reservations are included once; new operations are counted through purchases.
  with entries as (
    select reserved_cents as cost,created_at from public.studio_purchases where state<>'expired'
    union all
    select greatest(coalesce(o.reserved_cents,o.cost_cents,0),ceil(coalesce(o.actual_cost_micros,0)/10000.0)::bigint),o.created_at from public.studio_operations o
      where o.provider='meshy' and not exists(select 1 from public.studio_purchases s where s.operation_id=o.id)
  ) select coalesce(sum(cost),0),coalesce(sum(cost) filter(where created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC'),0),
    coalesce(sum(cost) filter(where created_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC'),0)
    into used,daily,monthly from entries;
  select (select count(*) from public.studio_purchases where state in ('checkout_pending','paid','dispatching','running','review'))
    + (select count(*) from public.studio_operations o where o.provider='meshy' and o.state in ('reserved','running')
      and not exists(select 1 from public.studio_purchases s where s.operation_id=o.id)) into active;
  select (select count(*) from public.studio_purchases where owner_id=p_owner and state<>'expired'
    and created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC')
    + (select count(*) from public.studio_operations o where o.owner_id=p_owner
      and o.created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC'
      and not exists(select 1 from public.studio_purchases s where s.operation_id=o.id)) into n;
  if used+t.cost_cents>cfg.budget_cents or daily+t.cost_cents>cfg.daily_cents or monthly+t.cost_cents>cfg.monthly_cents
    or active>=cfg.max_concurrent or n>=cfg.user_daily_limit then raise exception 'studio_budget'; end if;
  opts:=jsonb_build_object('model',t.model,'texture',t.texture,'textureResolution',t.texture_resolution,'resolution',t.resolution,'formats',to_jsonb(p_formats));
  insert into public.studio_purchases(owner_id,project_id,request_key,tier,label,options,price_cents,reserved_cents,max_credits)
    values(p_owner,p_project,p_key,t.tier,t.label,opts,t.price_cents,t.cost_cents,t.max_credits) returning * into r;
  return r;
end $$;

-- Reserve under the same provider lock as paid checkout. No payment or document is created.
create function public.studio_admin_reserve(p_owner uuid,p_project uuid,p_key uuid,p_tier text,p_formats text[])
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare cfg public.studio_provider_settings; t public.studio_price_tiers; p public.studio_projects;
  op public.studio_operations; used bigint; daily bigint; monthly bigint; active bigint; n bigint; opts jsonb;
begin
  if not exists(select 1 from public.profiles where id=p_owner and role='super_admin' and not coalesce(is_deactivated,false)) then
    raise exception 'studio_forbidden';
  end if;
  select * into cfg from public.studio_provider_settings where provider='meshy' for update;
  select * into op from public.studio_operations where owner_id=p_owner and request_key=p_key;
  if found then
    if not op.administrative or op.project_id is distinct from p_project or op.generation_options->>'tier' is distinct from p_tier
      or op.generation_options->'formats' is distinct from to_jsonb(p_formats) then raise exception 'studio_conflict'; end if;
    return jsonb_build_object('id',op.id,'created',false);
  end if;
  if exists(select 1 from public.studio_purchases where owner_id=p_owner and request_key=p_key) then raise exception 'studio_conflict'; end if;
  select * into t from public.studio_price_tiers where tier=p_tier;
  select * into p from public.studio_projects where id=p_project and owner_id=p_owner and archived_at is null;
  if p.id is null or p.moderation='rejected' or p.mode not in ('text','image')
    or (p.mode='text' and length(trim(p.description)) not between 1 and 800)
    or (p.mode='image' and (p.state<>'ready' or p.ext not in ('png','jpg','webp'))) then raise exception 'studio_project'; end if;
  if cfg.provider is null or not cfg.enabled or t.tier is null or not t.enabled or t.cost_cents is null
    or t.max_credits is null or t.max_credits < (20 + (case when t.texture then 10 + (case when t.texture_resolution='8k' then 5 else 0 end) else 0 end) + (case when t.resolution='standard' then 0 else 5 end))
    or cfg.credit_unit_cost_micros is null or t.max_credits::bigint*cfg.credit_unit_cost_micros > t.cost_cents::bigint*10000
    or (p.mode=any(cfg.allowed_modes)) is not true or (t.model=any(cfg.allowed_models)) is not true
    or cfg.user_daily_limit<=0 or cfg.max_concurrent<=0 or cfg.budget_cents<=0 or cfg.daily_cents<=0 or cfg.monthly_cents<=0 then raise exception 'studio_disabled'; end if;
  if p_formats is null or cardinality(p_formats) not between 1 and 6 or not ('glb'=any(p_formats))
    or not (p_formats <@ array['glb','obj','fbx','stl','usdz','3mf']::text[])
    or cardinality(p_formats)<>(select count(distinct x) from unnest(p_formats) x) then raise exception 'studio_formats'; end if;
  with entries as (
    select reserved_cents as cost,created_at from public.studio_purchases where state<>'expired'
    union all
    select greatest(coalesce(o.reserved_cents,o.cost_cents,0),ceil(coalesce(o.actual_cost_micros,0)/10000.0)::bigint),o.created_at from public.studio_operations o
      where o.provider='meshy' and not exists(select 1 from public.studio_purchases s where s.operation_id=o.id)
  ) select coalesce(sum(cost),0),coalesce(sum(cost) filter(where created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC'),0),
    coalesce(sum(cost) filter(where created_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC'),0)
    into used,daily,monthly from entries;
  select (select count(*) from public.studio_purchases where state in ('checkout_pending','paid','dispatching','running','review'))
    + (select count(*) from public.studio_operations o where o.provider='meshy' and o.state in ('reserved','running')
      and not exists(select 1 from public.studio_purchases s where s.operation_id=o.id)) into active;
  select (select count(*) from public.studio_purchases where owner_id=p_owner and state<>'expired'
    and created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC')
    + (select count(*) from public.studio_operations o where o.owner_id=p_owner
      and o.created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC'
      and not exists(select 1 from public.studio_purchases s where s.operation_id=o.id)) into n;
  if used+t.cost_cents>cfg.budget_cents or daily+t.cost_cents>cfg.daily_cents or monthly+t.cost_cents>cfg.monthly_cents
    or active>=cfg.max_concurrent or n>=cfg.user_daily_limit then raise exception 'studio_budget'; end if;
  opts:=jsonb_build_object('tier',t.tier,'model',t.model,'texture',t.texture,'textureResolution',t.texture_resolution,'resolution',t.resolution,'formats',to_jsonb(p_formats));
  insert into public.studio_operations(owner_id,project_id,provider,request_key,state,cost_cents,reserved_cents,generation_options,administrative,credit_unit_cost_micros)
    values(p_owner,p_project,'meshy',p_key,'reserved',t.cost_cents,t.cost_cents,opts,true,cfg.credit_unit_cost_micros) returning * into op;
  return jsonb_build_object('id',op.id,'created',true);
end $$;
create function public.studio_admin_claim(p_id uuid,p_owner uuid) returns boolean language plpgsql security definer
set search_path=pg_catalog,public as $$
begin
  update public.studio_operations set state='running' where id=p_id and owner_id=p_owner and administrative and state='reserved'
    and exists(select 1 from public.profiles where id=p_owner and role='super_admin' and not coalesce(is_deactivated,false));
  return found;
end $$;
revoke all on function public.studio_admin_reserve(uuid,uuid,uuid,text,text[]),public.studio_admin_claim(uuid,uuid) from public,anon,authenticated;
grant execute on function public.studio_admin_reserve(uuid,uuid,uuid,text,text[]),public.studio_admin_claim(uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
