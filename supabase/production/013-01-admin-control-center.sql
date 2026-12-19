begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$ begin
 if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
 or to_regclass('public.billing_sandbox') is not null then
   raise exception 'Expected verified Production project';
 end if;
end $$;
-- Preserve audit identifiers across account or shop deletion; ownership is checked by the management RPC.
create table public.admin_privileges (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null,
 shop_id uuid, kind text not null check(kind in ('plan','listing_limit','commission','ai','ad')),
 config jsonb not null, starts_at timestamptz not null default now(), ends_at timestamptz,
 reason text not null check(length(trim(reason)) between 3 and 500),
 created_by uuid not null, created_at timestamptz not null default now(),
 revoked_at timestamptz, revoked_by uuid,
 check(ends_at is null or ends_at>starts_at)
);
create index on public.admin_privileges(owner_id,kind,starts_at);
alter table public.admin_privileges enable row level security;
revoke all on public.admin_privileges from public,anon,authenticated;
grant select,insert,update on public.admin_privileges to service_role;
create table public.admin_privilege_history (
 id bigint generated always as identity primary key, privilege_id uuid not null references public.admin_privileges(id),
 actor uuid not null, action text not null, reason text not null, old_value jsonb, new_value jsonb not null,
 created_at timestamptz not null default now()
);
alter table public.admin_privilege_history enable row level security;
revoke all on public.admin_privilege_history from public,anon,authenticated,service_role;
grant select,insert on public.admin_privilege_history to service_role;
grant usage on sequence public.admin_privilege_history_id_seq to service_role;
create function public.admin_privilege_history_immutable() returns trigger language plpgsql
set search_path=public,pg_temp as $$ begin raise exception 'Append-only history'; end $$;
revoke all on function public.admin_privilege_history_immutable() from public,anon,authenticated,service_role;
create trigger admin_privilege_history_no_changes before update or delete on public.admin_privilege_history
for each row execute function public.admin_privilege_history_immutable();
create trigger admin_privilege_history_no_truncate before truncate on public.admin_privilege_history
for each statement execute function public.admin_privilege_history_immutable();
create function public.admin_privilege_active(p_owner uuid,p_kind text,p_shop uuid default null)
returns setof public.admin_privileges language sql stable security definer set search_path=public,pg_temp as $$
 select * from public.admin_privileges where owner_id=p_owner and kind=p_kind and revoked_at is null
 and starts_at<=now() and (ends_at is null or ends_at>now()) and (p_shop is null or shop_id=p_shop)
 order by starts_at desc,created_at desc,id desc
$$;
revoke all on function public.admin_privilege_active(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.admin_privilege_active(uuid,text,uuid) to service_role;
create function public.admin_privilege_manage(p_actor uuid,p_owner uuid,p_shop uuid,p_kind text,p_config jsonb,
 p_start timestamptz,p_end timestamptz,p_reason text,p_id uuid default null,p_revoke boolean default false)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare old public.admin_privileges; newrow public.admin_privileges; v_id uuid;
begin
 if not exists(select 1 from public.profiles where id=p_actor and role='super_admin' and not coalesce(is_deactivated,false)) then raise exception 'forbidden'; end if;
 if not exists(select 1 from public.profiles where id=p_owner and not coalesce(is_deactivated,false)) then raise exception 'owner'; end if;
 if p_shop is not null and not exists(select 1 from public.shops where id=p_shop and owner_id=p_owner) then raise exception 'shop'; end if;
 if p_id is not null then
   select * into old from public.admin_privileges where id=p_id for update;
   if not found or old.owner_id<>p_owner or old.kind<>p_kind or old.shop_id is distinct from p_shop or old.revoked_at is not null then raise exception 'invalid'; end if;
 end if;
 if p_reason is null or length(trim(p_reason)) not between 3 and 500 then raise exception 'reason'; end if;
 if p_revoke then
   if p_id is null then raise exception 'invalid'; end if;
   update public.admin_privileges set revoked_at=now(),revoked_by=p_actor where id=p_id returning * into newrow;
 else
   if p_start is null or (p_end is not null and p_end<=p_start) or p_config is null then raise exception 'dates'; end if;
   if p_kind='plan' then
     if p_shop is null or not exists(select 1 from public.plans where id=p_config->>'plan' and id in ('free','build','pro','business')) then raise exception 'plan'; end if;
     -- Monthly reference tariff only, never booked as a payment or MRR.
     p_config:=p_config || jsonb_build_object('monthly_nominal_cents',(
       select amount from public.billing_live_offers where id=p_config->>'plan'
     ),'collected_cents',0);

   elsif p_kind='listing_limit' then
     if p_shop is null or coalesce(p_config->>'limit','') !~ '^[0-9]{1,6}$' then raise exception 'limit'; end if;
   elsif p_kind='commission' then
     if p_shop is null or coalesce(p_config->>'bps','') !~ '^[0-9]{1,5}$' then raise exception 'commission'; end if;
     if (p_config->>'bps')::int>10000 then raise exception 'commission'; end if;
   elsif p_kind='ai' then
     if (p_config->>'count' is not null and (p_config->>'count') !~ '^[0-9]{1,6}$') or coalesce(p_config->>'daily','') !~ '^[0-9]{1,6}$'
       or coalesce(p_config->>'monthly','') !~ '^[0-9]{1,6}$' or coalesce(p_config->>'budget_cents','') !~ '^[0-9]{1,9}$'
       or jsonb_typeof(p_config->'tiers') is distinct from 'array' then raise exception 'ai'; end if;
     if jsonb_array_length(p_config->'tiers')=0 or not (p_config->'tiers' <@ '["standard","premium","ultra"]'::jsonb) then raise exception 'tiers'; end if;
   elsif p_kind='ad' then
     if p_shop is null or p_end is null or coalesce(p_config->>'campaign','') !~ '^[0-9a-fA-F-]{36}$' then raise exception 'campaign'; end if;
     perform pg_advisory_xact_lock(hashtextextended('ad:'||(select slot from public.ad_campaigns where id=(p_config->>'campaign')::uuid),0));
     if not exists(select 1 from public.ad_campaigns where id=(p_config->>'campaign')::uuid and shop_id=p_shop and owner_id is null
          and (status='draft' or (p_id is not null and id::text=old.config->>'campaign'))) then raise exception 'campaign'; end if;
     -- Snapshot the current published tariff. An unpublished price remains unknown.
     p_config:=p_config || jsonb_build_object('nominal_cents',(
       select case when a.price_published then ceil(extract(epoch from (p_end-p_start))/86400)::bigint*a.price_per_day_cents else null end
       from public.ad_campaigns c join public.ad_placements a on a.key=c.slot where c.id=(p_config->>'campaign')::uuid
     ),'collected_cents',0);

   else raise exception 'kind'; end if;
   if p_id is null then
     insert into public.admin_privileges(owner_id,shop_id,kind,config,starts_at,ends_at,reason,created_by)
     values(p_owner,p_shop,p_kind,p_config,p_start,p_end,p_reason,p_actor) returning * into newrow;
   else
     update public.admin_privileges set config=p_config,starts_at=p_start,ends_at=p_end,reason=p_reason where id=p_id returning * into newrow;
   end if;
 end if;
 if p_kind='ad' then
   if p_revoke then
     update public.ad_campaigns set status='paused',updated_at=now() where id=(newrow.config->>'campaign')::uuid and shop_id=p_shop;
   else
     if p_id is not null and old.config->>'campaign' is distinct from p_config->>'campaign' then raise exception 'campaign'; end if;
     if p_end<=now() or not exists(select 1 from public.ad_placements a join public.ad_campaigns c on c.slot=a.key
       where c.id=(p_config->>'campaign')::uuid and a.enabled
       and public.ad_max_concurrent(a.key,p_start,p_end,c.id,now())<a.capacity) then raise exception 'capacity'; end if;
     update public.ad_campaigns set starts_at=p_start,ends_at=p_end,status=case when p_start>now() then 'scheduled' else 'active' end,updated_at=now()
       where id=(p_config->>'campaign')::uuid and shop_id=p_shop and owner_id is null;
   end if;
 end if;
 insert into public.admin_privilege_history(privilege_id,actor,action,reason,old_value,new_value)
 values(newrow.id,p_actor,case when p_revoke then 'revoke' when p_id is null then 'create' else 'update' end,p_reason,
 case when p_id is null then null else to_jsonb(old) end,to_jsonb(newrow));
 return newrow.id;
end $$;
revoke all on function public.admin_privilege_manage(uuid,uuid,uuid,text,jsonb,timestamptz,timestamptz,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.admin_privilege_manage(uuid,uuid,uuid,text,jsonb,timestamptz,timestamptz,text,uuid,boolean) to service_role;

create or replace function public.admin_base_shop_cap(p_shop uuid) returns table(cap_value integer,shop_exists boolean)
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare legacy integer; ok boolean;
begin
  if public.plan_notice_phase(p_shop)='enforced' then return query select * from public.shop_future_cap(p_shop); return; end if;
  select exists(select 1 from public.shops where id=p_shop) into ok;
  if not ok then return query select null::integer,false; return; end if;
  select l.max_listings into legacy from (
    select case when p.max_listings is null then null
      when s.billing_live_plan_until > now() and s.stripe_live_subscription_id is not null
        then case when o.max_listings is null then null else greatest(p.max_listings,o.max_listings) end
      else p.max_listings end as max_listings
    from public.shops s join public.plans p on p.id=case when s.plan_expires_at<=now() or s.plan_starts_at>now() then 'free' else s.plan_id end
    left join public.billing_live_offers o on o.id=s.billing_live_plan_id where s.id=p_shop
  ) l;
  return query select legacy,true;
end $$;

revoke all on function public.admin_base_shop_cap(uuid) from public,anon,authenticated;
grant execute on function public.admin_base_shop_cap(uuid) to service_role;
create or replace function public.shop_current_cap(p_shop uuid) returns table(cap_value integer,shop_exists boolean)
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare base integer; found_shop boolean; owner uuid; extra integer; unlimited boolean:=false; r record;
begin
 select c.cap_value,c.shop_exists into base,found_shop from public.admin_base_shop_cap(p_shop) c;
 if not found_shop then return query select null::integer,false; return; end if;
 select owner_id into owner from public.shops where id=p_shop;
 for r in select * from public.admin_privilege_active(owner,'plan',p_shop) loop
   select max_listings into extra from public.billing_live_offers where id=r.config->>'plan';
   if found then
     if extra is null then unlimited:=true; else base:=greatest(base,extra); end if;
   end if;
 end loop;
 for r in select * from public.admin_privilege_active(owner,'listing_limit',p_shop) loop
   base:=greatest(base,(r.config->>'limit')::integer);
 end loop;
 -- A null baseline represents an unlimited existing right.
 if unlimited or (select c.cap_value is null from public.admin_base_shop_cap(p_shop) c) then base:=null; end if;
 return query select base,true;
end $$;
create function public.admin_shop_commission(p_shop uuid) returns integer
language sql stable security definer set search_path=public,pg_temp as $$
 select coalesce((select (p.config->>'bps')::integer from public.shops s
 cross join lateral public.admin_privilege_active(s.owner_id,'commission',s.id) p
 where s.id=p_shop order by p.starts_at desc,p.created_at desc,p.id desc limit 1),1000)
$$;
revoke all on function public.admin_shop_commission(uuid) from public,anon,authenticated;
grant execute on function public.admin_shop_commission(uuid) to service_role;
alter table public.studio_operations add column admin_privilege_id uuid references public.admin_privileges(id),
  add column admin_nominal_cents integer check(admin_nominal_cents>=0);

create function public.studio_privilege_reserve(p_owner uuid,p_project uuid,p_key uuid,p_tier text,p_formats text[])
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare cfg public.studio_provider_settings; t public.studio_price_tiers; p public.studio_projects;
  op public.studio_operations; privilege public.admin_privileges; used bigint; daily bigint; monthly bigint; active bigint; n bigint; opts jsonb;
begin
  if not exists(select 1 from public.profiles where id=p_owner and not coalesce(is_deactivated,false)) then raise exception 'studio_forbidden'; end if;
  select * into cfg from public.studio_provider_settings where provider='meshy' for update;
  select * into op from public.studio_operations where owner_id=p_owner and request_key=p_key;
  if found then
    if not op.administrative or op.project_id is distinct from p_project or op.generation_options->>'tier' is distinct from p_tier
      or op.generation_options->'formats' is distinct from to_jsonb(p_formats) then raise exception 'studio_conflict'; end if;
    return jsonb_build_object('id',op.id,'created',false);
  end if;
  select * into privilege from public.admin_privilege_active(p_owner,'ai') limit 1;
  if not found or not (privilege.config->'tiers' ? p_tier) then raise exception 'studio_privilege'; end if;
  if (select count(*) from public.studio_operations where admin_privilege_id=privilege.id and not coalesce(state='failed' and provider_status in ('FAILED','CANCELED') and consumed_credits=0,false))>=(privilege.config->>'count')::int
    or (select count(*) from public.studio_operations where admin_privilege_id=privilege.id and not coalesce(state='failed' and provider_status in ('FAILED','CANCELED') and consumed_credits=0,false) and created_at>=date_trunc('day',now()))>=(privilege.config->>'daily')::int
    or (select count(*) from public.studio_operations where admin_privilege_id=privilege.id and not coalesce(state='failed' and provider_status in ('FAILED','CANCELED') and consumed_credits=0,false) and created_at>=date_trunc('month',now()))>=(privilege.config->>'monthly')::int
    or (select coalesce(sum(case when state='failed' and provider_status in ('FAILED','CANCELED') and consumed_credits=0 then 0 else reserved_cents end),0) from public.studio_operations where admin_privilege_id=privilege.id) > (privilege.config->>'budget_cents')::bigint
    then raise exception 'studio_privilege_limit'; end if;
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
  if (select coalesce(sum(case when state='failed' and provider_status in ('FAILED','CANCELED') and consumed_credits=0 then 0 else reserved_cents end),0) from public.studio_operations where admin_privilege_id=privilege.id)+t.cost_cents>(privilege.config->>'budget_cents')::bigint then raise exception 'studio_privilege_limit'; end if;
  opts:=jsonb_build_object('tier',t.tier,'model',t.model,'texture',t.texture,'textureResolution',t.texture_resolution,'resolution',t.resolution,'formats',to_jsonb(p_formats));
  insert into public.studio_operations(owner_id,project_id,provider,request_key,state,cost_cents,reserved_cents,generation_options,administrative,credit_unit_cost_micros,admin_privilege_id,admin_nominal_cents)
    values(p_owner,p_project,'meshy',p_key,'reserved',t.cost_cents,t.cost_cents,opts,true,cfg.credit_unit_cost_micros,privilege.id,t.price_cents) returning * into op;
  return jsonb_build_object('id',op.id,'created',true);
end $$;

create function public.studio_privilege_claim(p_id uuid,p_owner uuid) returns boolean language plpgsql security definer
set search_path=public,pg_temp as $$
begin
 update public.studio_operations o set state='running' where o.id=p_id and o.owner_id=p_owner and o.state='reserved'
 and o.admin_privilege_id in (select id from public.admin_privilege_active(p_owner,'ai'))
 and exists(select 1 from public.profiles where id=p_owner and not coalesce(is_deactivated,false));
 return found;
end $$;
create function public.admin_privilege_ai_usage(p_id uuid) returns bigint language sql stable security definer
set search_path=public,pg_temp as $$
 select count(*) from public.studio_operations where admin_privilege_id=p_id
 and not coalesce(state='failed' and provider_status in ('FAILED','CANCELED') and consumed_credits=0,false)
$$;
revoke all on function public.admin_privilege_ai_usage(uuid) from public,anon,authenticated;
grant execute on function public.admin_privilege_ai_usage(uuid) to service_role;
create function public.admin_privilege_usage(p_ids uuid[]) returns table(id uuid,used bigint)
language sql stable security definer set search_path=public,pg_temp as $$
 select a.id,public.admin_privilege_ai_usage(a.id) from public.admin_privileges a
 where a.id=any(p_ids) and a.kind='ai'
$$;
revoke all on function public.admin_privilege_usage(uuid[]) from public,anon,authenticated;
grant execute on function public.admin_privilege_usage(uuid[]) to service_role;
revoke all on function public.studio_privilege_reserve(uuid,uuid,uuid,text,text[]),public.studio_privilege_claim(uuid,uuid) from public,anon,authenticated;
grant execute on function public.studio_privilege_reserve(uuid,uuid,uuid,text,text[]),public.studio_privilege_claim(uuid,uuid) to service_role;

-- Page the filtered directory in PostgreSQL so shop and Auth filters share the same result set.
create function public.admin_user_directory(p_actor uuid,p_query text,p_role text,p_status text,p_plan text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
  if not exists(select 1 from public.profiles where id=p_actor and role in ('operator','super_admin')
    and not coalesce(is_deactivated,false)) then raise exception 'forbidden'; end if;
  return (
    with matches as (
      select u.id,u.email,p.full_name,coalesce(p.role::text,'user') role,
        coalesce(p.is_deactivated,false) is_deactivated,u.email_confirmed_at is not null email_confirmed,
        coalesce(p.created_at,u.created_at) created_at,
        exists(select 1 from public.shops s where s.owner_id=u.id) has_shop
      from auth.users u left join public.profiles p on p.id=u.id
      where (p_role='' or coalesce(p.role::text,'user')=p_role)
        and (p_status='' or coalesce(p.is_deactivated,false)=(p_status='disabled'))
        and (p_plan='' or exists(select 1 from public.shops s where s.owner_id=u.id
          and (s.plan_id=p_plan or s.billing_live_plan_id=p_plan)))
        and (p_query='' or strpos(lower(coalesce(u.email,'')),lower(p_query))>0
          or strpos(lower(coalesce(p.full_name,'')),lower(p_query))>0 or u.id::text=lower(p_query)
          or exists(select 1 from public.shops s where s.owner_id=u.id and strpos(lower(s.name),lower(p_query))>0))
    ), page as (select * from matches order by created_at desc,id offset greatest(p_offset,0) limit 30)
    select jsonb_build_object('total',(select count(*) from matches),
      'rows',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id) from page),'[]'::jsonb))
  );
end $$;
revoke all on function public.admin_user_directory(uuid,text,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.admin_user_directory(uuid,text,text,text,text,integer) to service_role;

notify pgrst,'reload schema';
commit;
