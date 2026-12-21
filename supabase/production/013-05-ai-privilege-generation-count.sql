-- Optional total generation cap for new or explicitly edited AI grants. Existing grants are unchanged.
begin;
create or replace function public.admin_privilege_manage(p_actor uuid,p_owner uuid,p_shop uuid,p_kind text,p_config jsonb,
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
     if jsonb_typeof(p_config->'tiers') is distinct from 'array' then raise exception 'tiers'; end if;
     if jsonb_array_length(p_config->'tiers')=0 or not (p_config->'tiers' <@ '["standard","premium","ultra"]'::jsonb) then raise exception 'tiers'; end if;
     if p_config->>'limit_mode'='count_limited' then
       if coalesce(p_config->>'count','') !~ '^[1-9][0-9]{0,5}$' then raise exception 'ai'; end if;
       p_config:=jsonb_build_object('limit_mode','count_limited','tiers',p_config->'tiers','count',(p_config->>'count')::int);
     elsif p_config->>'limit_mode'='global_only' then
       p_config:=jsonb_build_object('limit_mode','global_only','tiers',p_config->'tiers',
         'count',null,'daily',null,'monthly',null,'budget_cents',null);
     else
       if p_config ? 'limit_mode' then raise exception 'ai'; end if;
       if (p_config->>'count' is not null and (p_config->>'count') !~ '^[0-9]{1,6}$') or coalesce(p_config->>'daily','') !~ '^[0-9]{1,6}$'
         or coalesce(p_config->>'monthly','') !~ '^[0-9]{1,6}$' or coalesce(p_config->>'budget_cents','') !~ '^[0-9]{1,9}$' then raise exception 'ai'; end if;
     end if;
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
create or replace function public.studio_privilege_reserve(p_owner uuid,p_project uuid,p_key uuid,p_tier text,p_formats text[])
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
  if privilege.config->>'limit_mode'='count_limited' and
    public.admin_privilege_ai_usage(privilege.id)>=(privilege.config->>'count')::bigint
    then raise exception 'studio_privilege_limit'; end if;
  if coalesce(privilege.config->>'limit_mode','') not in ('global_only','count_limited') then
  if (select count(*) from public.studio_operations where admin_privilege_id=privilege.id and not coalesce(state='failed' and provider_status in ('FAILED','CANCELED') and consumed_credits=0,false))>=(privilege.config->>'count')::int
    or (select count(*) from public.studio_operations where admin_privilege_id=privilege.id and not coalesce(state='failed' and provider_status in ('FAILED','CANCELED') and consumed_credits=0,false) and created_at>=date_trunc('day',now()))>=(privilege.config->>'daily')::int
    or (select count(*) from public.studio_operations where admin_privilege_id=privilege.id and not coalesce(state='failed' and provider_status in ('FAILED','CANCELED') and consumed_credits=0,false) and created_at>=date_trunc('month',now()))>=(privilege.config->>'monthly')::int
    or (select coalesce(sum(case when state='failed' and provider_status in ('FAILED','CANCELED') and consumed_credits=0 then 0 else reserved_cents end),0) from public.studio_operations where admin_privilege_id=privilege.id) > (privilege.config->>'budget_cents')::bigint
    then raise exception 'studio_privilege_limit'; end if;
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
  if coalesce(privilege.config->>'limit_mode','') not in ('global_only','count_limited') then
  if (select coalesce(sum(case when state='failed' and provider_status in ('FAILED','CANCELED') and consumed_credits=0 then 0 else reserved_cents end),0) from public.studio_operations where admin_privilege_id=privilege.id)+t.cost_cents>(privilege.config->>'budget_cents')::bigint then raise exception 'studio_privilege_limit'; end if;
  end if;
  opts:=jsonb_build_object('tier',t.tier,'model',t.model,'texture',t.texture,'textureResolution',t.texture_resolution,'resolution',t.resolution,'formats',to_jsonb(p_formats));
  insert into public.studio_operations(owner_id,project_id,provider,request_key,state,cost_cents,reserved_cents,generation_options,administrative,credit_unit_cost_micros,admin_privilege_id,admin_nominal_cents)
    values(p_owner,p_project,'meshy',p_key,'reserved',t.cost_cents,t.cost_cents,opts,true,cfg.credit_unit_cost_micros,privilege.id,t.price_cents) returning * into op;
  return jsonb_build_object('id',op.id,'created',true);
end $$;
revoke all on function public.admin_privilege_manage(uuid,uuid,uuid,text,jsonb,timestamptz,timestamptz,text,uuid,boolean), public.studio_privilege_reserve(uuid,uuid,uuid,text,text[]) from public,anon,authenticated;
grant execute on function public.admin_privilege_manage(uuid,uuid,uuid,text,jsonb,timestamptz,timestamptz,text,uuid,boolean), public.studio_privilege_reserve(uuid,uuid,uuid,text,text[]) to service_role;
notify pgrst,'reload schema';
commit;
