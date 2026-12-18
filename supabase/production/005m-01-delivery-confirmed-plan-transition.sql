-- Prepare only. Applying this migration does not send mail or start any period.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';
do $$ begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
     and current_setting('printingbg.test',true) is distinct from 'yes' then
    raise exception 'Verified project or isolated test required';
  end if;
  if to_regclass('public.plan_notifications') is null or to_regclass('public.email_budget_ledger') is null
     or to_regprocedure('public.shop_future_cap(uuid)') is null then raise exception 'Missing prerequisites'; end if;
  if exists(select 1 from public.plan_transition where started_at is not null) then
    raise exception 'Legacy transition already started; manual review required';
  end if;
end $$;

create table public.plan_notice_versions (
  id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),
  created_by uuid not null, intro text not null check(length(intro) between 1 and 500),
  start_on date not null, end_on date not null check(end_on = start_on + 30),
  state text not null default 'draft' check(state in ('draft','approved','queued')),
  approved_by uuid, approved_at timestamptz, queued_at timestamptz
);
create table public.plan_notice_recipients (
  id uuid primary key default gen_random_uuid(), version_id uuid not null references public.plan_notice_versions(id),
  shop_id uuid not null, owner_id uuid not null, current_cap integer, future_cap integer,
  active_count integer not null, excess_count integer not null,
  subject text not null, html text not null, body_text text not null,
  notification_id uuid unique references public.plan_notifications(id),
  superseded_at timestamptz, unique(version_id,shop_id)
);
create index plan_notice_recipient_shop on public.plan_notice_recipients(shop_id);
alter table public.plan_notice_versions enable row level security;
alter table public.plan_notice_recipients enable row level security;
revoke all on public.plan_notice_versions, public.plan_notice_recipients from public,anon,authenticated,service_role;
grant select on public.plan_notice_versions,public.plan_notice_recipients to service_role;

alter table public.plan_notifications drop constraint plan_notifications_kind_check;
alter table public.plan_notifications add constraint plan_notifications_kind_check check (kind in (
  'grace_started','grace_15d','grace_7d','grace_24h','limit_applied','listings_hidden','upgrade_ok',
  'subscription_expiring','payment_failed','purchase_ok','downgrade_scheduled','downgrade_reminder',
  'payment_recovered','subscription_canceled','transition_notice'));

-- Include changes to terms even when no listing currently exceeds the future cap.
create function public.plan_notice_audience()
returns table(shop_id uuid,owner_id uuid,current_cap integer,future_cap integer,active_count integer,excess_count integer)
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  return query with base as (
    select s.id,s.owner_id,
      case when s.plan_expires_at <= now() or s.plan_starts_at > now() then 'free' else s.plan_id end as old_id
    from public.shops s where s.owner_id is not null and not exists (
      select 1 from public.plan_notice_recipients r join public.plan_notice_versions v on v.id=r.version_id
      where r.shop_id=s.id and r.superseded_at is null and v.state='queued'
        and (v.start_on > (now() at time zone 'Europe/Sofia')::date or public.plan_notice_valid(r.id)))
  ), terms as (
    select b.*, c.cap_value as cur, f.cap_value as fut, p.name as old_name, p.price_monthly as old_price,
      case when b.old_id in ('build','pro','business') then b.old_id else 'free' end as new_id
    from base b cross join lateral public.shop_current_cap(b.id) c
      cross join lateral public.shop_future_cap(b.id) f left join public.plans p on p.id=b.old_id
    where c.shop_exists and f.shop_exists
  )
  select t.id,t.owner_id,t.cur,t.fut, n.cnt, case when t.fut is null then 0 else greatest(n.cnt-t.fut,0) end
  from terms t join public.billing_live_offers o on o.id=t.new_id
  cross join lateral (select count(*)::integer cnt from public.listings l where l.shop_id=t.id and l.is_active and not l.is_request_order) n
  where t.cur is distinct from t.fut or round(coalesce(t.old_price,0)*100) is distinct from o.amount
     or t.old_name is distinct from (case t.new_id when 'build' then 'Build' when 'pro' then 'Build Pro' when 'business' then 'Business' else 'Free' end);
end $$;

create function public.plan_notice_actor(p_actor uuid) returns void language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if not exists(select 1 from public.profiles where id=p_actor and role='super_admin' and not coalesce(is_deactivated,false)) then
    raise exception 'Active super admin required' using errcode='42501';
  end if;
end $$;

-- Snapshot exact rendered messages. Only the server can call this after authenticating the administrator.
create function public.plan_notice_create(p_actor uuid,p_intro text,p_start date,p_rows jsonb) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare v uuid; expected integer; actual integer;
begin
  perform public.plan_notice_actor(p_actor);
  if p_intro is null or length(p_intro) not between 1 and 500 or p_start is null
     or p_start <= (now() at time zone 'Europe/Sofia')::date + 1
     or jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Invalid draft'; end if;
  select count(*) into expected from public.plan_notice_audience();
  select count(*) into actual from jsonb_to_recordset(p_rows) as r(shop_id uuid);
  if (select count(distinct owner_id) from public.plan_notice_audience())<>expected then
    raise exception 'Multiple shops per owner require manual review'; end if;
  if expected=0 or actual<>expected or exists (
    (select shop_id,owner_id,current_cap,future_cap,active_count,excess_count from public.plan_notice_audience()
     except select shop_id,owner_id,current_cap,future_cap,active_count,excess_count
       from jsonb_to_recordset(p_rows) as r(shop_id uuid,owner_id uuid,current_cap integer,future_cap integer,active_count integer,excess_count integer))
    union all
    (select shop_id,owner_id,current_cap,future_cap,active_count,excess_count
       from jsonb_to_recordset(p_rows) as r(shop_id uuid,owner_id uuid,current_cap integer,future_cap integer,active_count integer,excess_count integer)
     except select shop_id,owner_id,current_cap,future_cap,active_count,excess_count from public.plan_notice_audience())
  ) or (select count(distinct shop_id) from jsonb_to_recordset(p_rows) as r(shop_id uuid))<>expected then
    raise exception 'Audience changed; prepare a new draft';
  end if;
  if exists(select 1 from jsonb_to_recordset(p_rows) as r(subject text,html text,body_text text)
     where coalesce(length(subject),0) not between 1 and 200 or coalesce(length(html),0) not between 1 and 30000
       or coalesce(length(body_text),0) not between 1 and 10000) then raise exception 'Invalid message'; end if;
  insert into public.plan_notice_versions(created_by,intro,start_on,end_on) values(p_actor,p_intro,p_start,p_start+30) returning id into v;
  insert into public.plan_notice_recipients(version_id,shop_id,owner_id,current_cap,future_cap,active_count,excess_count,subject,html,body_text)
    select v,shop_id,owner_id,current_cap,future_cap,active_count,excess_count,subject,html,body_text
    from jsonb_to_recordset(p_rows) as r(shop_id uuid,owner_id uuid,current_cap integer,future_cap integer,active_count integer,excess_count integer,subject text,html text,body_text text);
  return v;
end $$;

create function public.plan_notice_approve(p_actor uuid,p_version uuid) returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
begin
  perform public.plan_notice_actor(p_actor);
  update public.plan_notice_versions set state='approved',approved_by=p_actor,approved_at=now()
    where id=p_version and state='draft' and start_on > (now() at time zone 'Europe/Sofia')::date + 1;
  return found;
end $$;

create function public.plan_notice_queue(p_actor uuid,p_version uuid) returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare v public.plan_notice_versions%rowtype; item record; nid uuid; n integer:=0;
begin
  perform public.plan_notice_actor(p_actor);
  perform pg_advisory_xact_lock(hashtext('printingbg-plan-notice-queue'));
  select * into v from public.plan_notice_versions where id=p_version for update;
  if not found or v.state<>'approved' or v.start_on <= (now() at time zone 'Europe/Sofia')::date + 1 then
    raise exception 'Approved future version required'; end if;
  if exists (
    (select shop_id,owner_id,current_cap,future_cap,active_count,excess_count from public.plan_notice_audience()
     except select shop_id,owner_id,current_cap,future_cap,active_count,excess_count from public.plan_notice_recipients where version_id=v.id)
    union all
    (select shop_id,owner_id,current_cap,future_cap,active_count,excess_count from public.plan_notice_recipients where version_id=v.id
     except select shop_id,owner_id,current_cap,future_cap,active_count,excess_count from public.plan_notice_audience())
  ) then raise exception 'Audience changed; prepare and approve a new version'; end if;
  if exists(select 1 from public.plan_notice_recipients r join public.plan_notice_versions w on w.id=r.version_id
    where w.state='queued' and r.superseded_at is null and r.shop_id in (select shop_id from public.plan_notice_recipients where version_id=v.id)
      and (w.start_on > (now() at time zone 'Europe/Sofia')::date or public.plan_notice_valid(r.id))) then
    raise exception 'Existing notice requires review';
  end if;
  update public.plan_notice_recipients r set superseded_at=now() from public.plan_notice_versions w
    where w.id=r.version_id and w.state='queued' and r.superseded_at is null
      and r.shop_id in (select shop_id from public.plan_notice_recipients where version_id=v.id)
      and not public.plan_notice_valid(r.id) and w.start_on <= (now() at time zone 'Europe/Sofia')::date;
  for item in select * from public.plan_notice_recipients where version_id=v.id loop
    insert into public.plan_notifications(shop_id,user_id,kind,dedupe_key,payload)
      values(item.shop_id,item.owner_id,'transition_notice','transition_notice:'||item.id,jsonb_build_object('recipient_id',item.id))
      returning id into nid;
    update public.plan_notice_recipients set notification_id=nid where id=item.id;
    n:=n+1;
  end loop;
  update public.plan_notice_versions set state='queued',queued_at=now() where id=v.id;
  return n;
end $$;

-- A provider-confirmed delivery before the approved start is mandatory. Negative events permanently hold that attempt.
create function public.plan_notice_valid(p_recipient uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select exists(
    select 1 from public.plan_notice_recipients r join public.plan_notice_versions v on v.id=r.version_id
      join public.plan_notifications n on n.id=r.notification_id
      join public.shops s on s.id=r.shop_id and s.owner_id=r.owner_id
      join public.email_budget_ledger l on l.idem_key='plan-notification/'||n.id::text and l.state='sent'
    where r.id=p_recipient and r.superseded_at is null and v.state='queued' and n.email_state='sent'
      and l.provider_message_id is not null and l.delivery_state='delivered' and l.delivery_at is not null
      and l.delivery_at <= (v.start_on::timestamp at time zone 'Europe/Sofia')
      and not exists(select 1 from public.email_provider_events e where e.provider_message_id=l.provider_message_id
        and e.event_type in ('email.bounced','email.suppressed','email.failed','email.complained'))
  )
$$;

create function public.plan_notice_phase(p_shop uuid) returns text language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce((select case when now() < (v.start_on::timestamp at time zone 'Europe/Sofia') then 'not_started'
    when now() < (v.end_on::timestamp at time zone 'Europe/Sofia') then 'grace' else 'enforced' end
    from public.plan_notice_recipients r join public.plan_notice_versions v on v.id=r.version_id
    where r.shop_id=p_shop and public.plan_notice_valid(r.id) order by v.created_at desc limit 1),'not_started')
$$;

-- Aggregate phase is for existing scheduler integrations only. Entitlements remain per shop.
create or replace function public.plan_transition_phase() returns text language sql stable security definer set search_path=public,pg_temp as $$
  select case when exists(select 1 from public.plan_notice_recipients r where public.plan_notice_phase(r.shop_id)='enforced') then 'enforced'
    when exists(select 1 from public.plan_notice_recipients r where public.plan_notice_phase(r.shop_id)='grace') then 'grace'
    else 'not_started' end
$$;

-- Legacy entry point must never start a global clock.
create or replace function public.plan_transition_start(p_actor uuid,p_days integer default 30) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin raise exception 'Global start disabled; use an approved, delivered notice' using errcode='42501'; end $$;

create or replace function public.shop_current_cap(p_shop uuid) returns table(cap_value integer,shop_exists boolean)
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

create or replace function public.plan_transition_preview(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare cur integer; fut integer; known boolean; active integer; hidden integer; affected jsonb; starts timestamptz; ends timestamptz;
begin
  select c.cap_value,c.shop_exists into cur,known from public.shop_current_cap(p_shop) c;
  if not coalesce(known,false) then return jsonb_build_object('found',false); end if;
  select f.cap_value into fut from public.shop_future_cap(p_shop) f;
  select count(*) into active from public.listings where shop_id=p_shop and is_active and not is_request_order;
  select count(*) into hidden from public.listings where shop_id=p_shop and hidden_reason='plan_limit' and not is_active;
  select coalesce(jsonb_agg(x.id order by x.rn),'[]') into affected from (
    select l.id,row_number() over(order by (c.listing_id is null),l.created_at asc,l.id asc) rn
    from public.listings l left join public.plan_transition_choices c on c.shop_id=l.shop_id and c.listing_id=l.id
    where l.shop_id=p_shop and l.is_active and not l.is_request_order) x where fut is not null and x.rn>fut;
  select v.start_on::timestamp at time zone 'Europe/Sofia',v.end_on::timestamp at time zone 'Europe/Sofia'
    into starts,ends from public.plan_notice_recipients r join public.plan_notice_versions v on v.id=r.version_id
    where r.shop_id=p_shop and public.plan_notice_valid(r.id) order by v.created_at desc limit 1;
  return jsonb_build_object('found',true,'phase',public.plan_notice_phase(p_shop),'grace_days',30,'started_at',starts,'ends_at',ends,
    'current_cap',cur,'future_cap',fut,'active',active,'hidden_by_limit',hidden,'affected_ids',affected,'affected',jsonb_array_length(affected));
end $$;

create or replace function public.plan_transition_apply(p_shop uuid) returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare cap integer; known boolean; hidden integer:=0; ends timestamptz;
begin
  perform 1 from public.shops where id=p_shop for update;
  if public.plan_notice_phase(p_shop)<>'enforced' then return 0; end if;
  select c.cap_value,c.shop_exists into cap,known from public.shop_current_cap(p_shop) c;
  if not coalesce(known,false) then return 0; end if;
  if cap is not null then
    with ranked as (
      select l.id,row_number() over(order by (c.listing_id is null),l.created_at asc,l.id asc) rn
      from public.listings l left join public.plan_transition_choices c on c.shop_id=l.shop_id and c.listing_id=l.id
      where l.shop_id=p_shop and l.is_active and not l.is_request_order
    ) update public.listings l set is_active=false,hidden_reason='plan_limit',hidden_at=now()
      from ranked r where l.id=r.id and r.rn>cap;
    get diagnostics hidden=row_count;
  end if;
  select v.end_on::timestamp at time zone 'Europe/Sofia' into ends from public.plan_notice_recipients r
    join public.plan_notice_versions v on v.id=r.version_id where r.shop_id=p_shop and public.plan_notice_valid(r.id)
    order by v.created_at desc limit 1;
  if ends is null then raise exception 'Delivery changed; hold enforcement'; end if;
  perform public.plan_notify(p_shop,'limit_applied','limit_applied:'||p_shop||':'||ends::text,jsonb_build_object('cap',cap));
  if hidden>0 then perform public.plan_notify(p_shop,'listings_hidden','listings_hidden:'||p_shop||':'||ends::text,
    jsonb_build_object('hidden',hidden,'cap',cap)); end if;
  return hidden;
end $$;

create or replace function public.plan_transition_apply_all() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r record; n integer:=0; h integer:=0;
begin
  for r in select distinct shop_id from public.plan_notice_recipients where public.plan_notice_valid(id)
    and public.plan_notice_phase(shop_id)='enforced' order by shop_id loop
    h:=h+public.plan_transition_apply(r.shop_id); n:=n+1;
  end loop;
  return jsonb_build_object('shops',n,'hidden',h);
end $$;

create or replace function public.plan_notifications_schedule(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare r record; ends timestamptz; pv jsonb; n integer:=0; k text;
begin
  for r in select x.id,x.shop_id,v.start_on,v.end_on from public.plan_notice_recipients x
    join public.plan_notice_versions v on v.id=x.version_id where public.plan_notice_valid(x.id) loop
    ends:=r.end_on::timestamp at time zone 'Europe/Sofia';
    if p_now < (r.start_on::timestamp at time zone 'Europe/Sofia') or p_now>=ends then continue; end if;
    pv:=public.plan_transition_preview(r.shop_id);
    if coalesce((pv->>'affected')::integer,0)=0 then continue; end if;
    foreach k in array array['grace_15d','grace_7d','grace_24h'] loop
      if ends-p_now <= (case k when 'grace_15d' then interval '15 days' when 'grace_7d' then interval '7 days' else interval '24 hours' end)
        and public.plan_notify(r.shop_id,k,k||':'||r.id,
          jsonb_set(pv,'{ends_at}',to_jsonb(ends)) || jsonb_build_object('notice_recipient_id',r.id)) then n:=n+1; end if;
    end loop;
  end loop;
  return n;
end $$;

-- Existing paid-plan calculations also use the individual, delivery-confirmed phase.
create or replace function public.shop_cap_with_offer(p_shop uuid,p_offer text) returns integer
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare s record; legacy_id text; legacy_cap integer; free_cap integer; offer_cap integer; base integer;
begin
  select * into s from public.shops where id=p_shop;
  if not found then return null; end if;
  legacy_id:=case when s.plan_expires_at<=now() or s.plan_starts_at>now() then 'free' else s.plan_id end;
  select max_listings into legacy_cap from public.plans where id=legacy_id;
  if public.plan_notice_phase(p_shop)='enforced' and legacy_id='free' then
    select max_listings into free_cap from public.billing_live_offers where id='free'; base:=free_cap;
  else base:=legacy_cap; end if;
  if p_offer is null then return base; end if;
  select max_listings into offer_cap from public.billing_live_offers where id=p_offer;
  return case when base is null or offer_cap is null then null else greatest(base,offer_cap) end;
end $$;

create function public.plan_notice_payload(p_notification uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare r record;
begin
  select x.*,v.start_on,v.state into r from public.plan_notice_recipients x
    join public.plan_notice_versions v on v.id=x.version_id join public.shops s on s.id=x.shop_id and s.owner_id=x.owner_id
    where x.notification_id=p_notification and x.superseded_at is null;
  if not found or r.state<>'queued' or r.start_on <= (now() at time zone 'Europe/Sofia')::date then return null; end if;
  if exists(select 1 from public.email_budget_ledger where idem_key='plan-notification/'||p_notification::text and state='sent' and provider_message_id is not null) then
    return jsonb_build_object('already_sent',true); end if;
  -- An uncertain attempt outside Resend's idempotency window must be reviewed manually.
  if exists(select 1 from public.email_budget_ledger where idem_key='plan-notification/'||p_notification::text
    and (state='expired' or created_at<now()-interval '23 hours')) then return null; end if;
  return jsonb_build_object('owner_id',r.owner_id,'subject',r.subject,'html',r.html,'text',r.body_text);
end $$;

create function public.plan_notice_retry(p_actor uuid,p_recipient uuid) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare r record; nid uuid;
begin
  perform public.plan_notice_actor(p_actor);
  perform pg_advisory_xact_lock(hashtext('printingbg-plan-notice-queue'));
  select x.*,v.start_on into r from public.plan_notice_recipients x join public.plan_notice_versions v on v.id=x.version_id
    where x.id=p_recipient and x.superseded_at is null and v.state='queued' for update of x;
  if not found or r.start_on <= (now() at time zone 'Europe/Sofia')::date + 1
    or not exists(select 1 from public.plan_notifications n where n.id=r.notification_id and (
      (n.email_state='sent' and exists(select 1 from public.email_budget_ledger l where l.idem_key='plan-notification/'||n.id::text
        and l.state='sent' and l.delivery_state in ('bounced','failed')))
      or (n.email_state in ('failed','skipped') and not exists(select 1 from public.email_budget_ledger l
        where l.idem_key='plan-notification/'||n.id::text))))
    or public.plan_notice_valid(p_recipient) then raise exception 'Confirmed failed delivery and future date required'; end if;
  insert into public.plan_notifications(shop_id,user_id,kind,dedupe_key,payload)
    values(r.shop_id,r.owner_id,'transition_notice','transition_notice_retry:'||r.id||':'||gen_random_uuid(),
      jsonb_build_object('recipient_id',r.id)) returning id into nid;
  update public.plan_notice_recipients set notification_id=nid where id=r.id;
  return nid;
end $$;

create function public.plan_notice_status(p_version uuid default null) returns table(
  recipient_id uuid,version_id uuid,shop_id uuid,start_on date,end_on date,version_state text,
  email_state text,delivery_state text,valid boolean,superseded boolean)
language sql stable security definer set search_path=public,pg_temp as $$
  select r.id,v.id,r.shop_id,v.start_on,v.end_on,v.state,n.email_state,l.delivery_state,
    public.plan_notice_valid(r.id),r.superseded_at is not null
  from public.plan_notice_recipients r join public.plan_notice_versions v on v.id=r.version_id
  left join public.plan_notifications n on n.id=r.notification_id
  left join lateral (select x.delivery_state from public.email_budget_ledger x where x.idem_key='plan-notification/'||n.id::text
    order by x.created_at desc limit 1) l on true
  where p_version is null or v.id=p_version order by v.created_at desc,r.shop_id
$$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('plan_notice_audience','plan_notice_actor','plan_notice_create','plan_notice_approve',
      'plan_notice_queue','plan_notice_valid','plan_notice_phase','plan_notice_payload','plan_notice_retry','plan_notice_status')
  loop
    execute format('revoke all on function %s from public,anon,authenticated',f.signature);
    execute format('grant execute on function %s to service_role',f.signature);
  end loop;
end $$;
commit;
