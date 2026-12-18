-- Central email management. No messages are queued by this migration.
begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
do $$ begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    and current_setting('printingbg.test',true) is distinct from 'yes' then raise exception 'Verified project or isolated test required'; end if;
  if to_regprocedure('public.plan_notice_create(uuid,text,date,jsonb)') is null
    or to_regprocedure('public.plan_notice_queue(uuid,uuid)') is null then raise exception 'Missing notice workflow'; end if;
end $$;

create function public.admin_email_address_eligible(address text) returns boolean
language sql immutable set search_path=pg_catalog as $$
  select coalesce(length(address)<=254 and address ~* '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:[.][a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$'
    and lower(split_part(address,'@',2)) !~ '(^|[.])(invalid|test|example|localhost)$'
    and lower(split_part(address,'@',2)) !~ '(^|[.])example[.](com|org|net)$',false)
$$;
revoke all on function public.admin_email_address_eligible(text) from public,anon,authenticated;
grant execute on function public.admin_email_address_eligible(text) to service_role;

alter table public.plan_notice_versions drop constraint plan_notice_duration_31;
alter table public.plan_notice_versions add constraint plan_notice_duration_min check(end_on>=start_on+30 and end_on<=start_on+365);
alter table public.plan_notice_versions add column message_subject text, add column message_body text;
create table public.admin_email_templates (
  id uuid primary key default gen_random_uuid(), name text not null check(length(name) between 1 and 150),
  category text not null check(category in ('service','contract','marketing')),
  subject text not null check(length(subject) between 1 and 150),
  body text not null check(length(body) between 1 and 12000),
  created_by uuid not null, created_at timestamptz not null default now()
);
alter table public.admin_email_templates enable row level security;
revoke all on public.admin_email_templates from public,anon,authenticated;
grant select,insert,delete on public.admin_email_templates to service_role;

create or replace function public.admin_communication_audience(p_audience text, p_offset integer, p_limit integer)
returns jsonb language sql stable security definer set search_path = '' as $$
  with eligible as (
    select u.id, u.email, exists(select 1 from public.shops s where s.owner_id=u.id) seller
    from auth.users u where u.deleted_at is null and u.email_confirmed_at is not null and public.admin_email_address_eligible(u.email)
  ), filtered as (
    select * from eligible where p_audience='all' or (p_audience='sellers' and seller) or (p_audience='buyers' and not seller)
  ) select jsonb_build_object('count',(select count(*) from filtered),'rows',coalesce((
    select jsonb_agg(to_jsonb(x)) from (select id,email,seller from filtered order by id
    offset greatest(0,p_offset) limit greatest(1,least(p_limit,100))) x),'[]'::jsonb))
$$;

-- Only the server can call this function after the super-admin's explicit review.
-- The durable request key and recipient primary key prevent duplicate enqueues.
create or replace function public.admin_queue_service_notice(p_key uuid, p_actor uuid, p_reason text, p_justification text,
  p_audience text, p_users uuid[], p_subject text, p_body text, p_html text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare n uuid; u record; q uuid; total integer := 0;
begin
  if p_reason not in ('security_incident','required_account_change','service_interruption')
    or p_audience not in ('all','sellers','buyers','selected') or p_html is null then raise invalid_parameter_value; end if;
  insert into public.service_notices(request_key,created_by,reason,justification,audience,subject,body)
    values(p_key,p_actor,p_reason,p_justification,p_audience,p_subject,p_body)
    on conflict(request_key) do nothing returning id into n;
  if n is null then
    select id into n from public.service_notices where request_key=p_key;
    return jsonb_build_object('id',n,'count',(select count(*) from public.service_notice_recipients where notice_id=n));
  end if;
  for u in select a.id,a.email from auth.users a where a.deleted_at is null and a.email_confirmed_at is not null and public.admin_email_address_eligible(a.email)
    and (p_audience='all' or (p_audience='sellers' and exists(select 1 from public.shops s where s.owner_id=a.id))
      or (p_audience='buyers' and not exists(select 1 from public.shops s where s.owner_id=a.id))
      or (p_audience='selected' and a.id=any(p_users))) order by a.id
  loop
    total := total+1;
    if total>5000 then raise exception 'audience too large'; end if;
    q := public.email_direct_enqueue('required_service_notice','high',jsonb_build_object(
      'from','3DPrintingBG <noreply@3dprintingbg.com>','to',u.email,'subject',p_subject,
      'html',p_html||'<!-- notice:'||n::text||' -->'),now());
    insert into public.service_notice_recipients(notice_id,user_id,queue_id) values(n,u.id,q);
  end loop;
  if total=0 then raise exception 'empty audience'; end if;
  return jsonb_build_object('id',n,'count',total);
end $$;

create or replace function public.plan_notice_audience()
returns table(shop_id uuid,owner_id uuid,current_cap integer,future_cap integer,active_count integer,excess_count integer)
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  return query with base as (
    select s.id,s.owner_id,
      case when s.plan_expires_at <= now() or s.plan_starts_at > now() then 'free' else s.plan_id end as old_id
    from public.shops s where s.owner_id is not null and exists (select 1 from auth.users u where u.id=s.owner_id and u.deleted_at is null and u.email_confirmed_at is not null and public.admin_email_address_eligible(u.email)) and not exists (
      select 1 from public.plan_notice_recipients r join public.plan_notice_versions v on v.id=r.version_id
      where r.shop_id=s.id and r.owner_id=s.owner_id and r.superseded_at is null and v.state='queued')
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

create or replace function public.plan_notice_create(p_actor uuid,p_intro text,p_start date,p_rows jsonb) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare v uuid; expected integer; actual integer;
begin
  perform public.plan_notice_actor(p_actor);
  if p_intro is null or length(p_intro) not between 1 and 500 or p_start is null
     or p_start < (now() at time zone 'Europe/Sofia')::date
     or jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Invalid draft'; end if;
  select count(*) into expected from public.plan_notice_audience();
  select count(*) into actual from jsonb_to_recordset(p_rows) as r(shop_id uuid);
  if actual=0 or actual>expected
    or (select count(distinct shop_id) from jsonb_to_recordset(p_rows) as r(shop_id uuid))<>actual
    or (select count(distinct owner_id) from jsonb_to_recordset(p_rows) as r(owner_id uuid))<>actual
    or exists (
      select shop_id,owner_id,current_cap,future_cap,active_count,excess_count
      from jsonb_to_recordset(p_rows) as r(shop_id uuid,owner_id uuid,current_cap integer,future_cap integer,active_count integer,excess_count integer)
      except select shop_id,owner_id,current_cap,future_cap,active_count,excess_count from public.plan_notice_audience()
    ) then raise exception 'Audience changed; prepare a new draft'; end if;
  if exists(select 1 from jsonb_to_recordset(p_rows) as r(subject text,html text,body_text text)
     where coalesce(length(subject),0) not between 1 and 200 or coalesce(length(html),0) not between 1 and 30000
       or coalesce(length(body_text),0) not between 1 and 10000) then raise exception 'Invalid message'; end if;
  insert into public.plan_notice_versions(created_by,intro,start_on,end_on) values(p_actor,p_intro,p_start,p_start+31) returning id into v;
  insert into public.plan_notice_recipients(version_id,shop_id,owner_id,current_cap,future_cap,active_count,excess_count,subject,html,body_text)
    select v,shop_id,owner_id,current_cap,future_cap,active_count,excess_count,subject,html,body_text
    from jsonb_to_recordset(p_rows) as r(shop_id uuid,owner_id uuid,current_cap integer,future_cap integer,active_count integer,excess_count integer,subject text,html text,body_text text);
  return v;
end $$;

create or replace function public.plan_notice_queue(p_actor uuid,p_version uuid) returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare v public.plan_notice_versions%rowtype; item record; nid uuid; n integer:=0;
begin
  perform public.plan_notice_actor(p_actor);
  perform pg_advisory_xact_lock(hashtext('printingbg-plan-notice-queue'));
  select * into v from public.plan_notice_versions where id=p_version for update;
  if not found or v.state<>'approved' or v.start_on < (now() at time zone 'Europe/Sofia')::date then
    raise exception 'Approved current or future version required'; end if;
  if not exists(select 1 from public.plan_notice_recipients where version_id=v.id) or exists (
    select shop_id,owner_id,current_cap,future_cap,active_count,excess_count
      from public.plan_notice_recipients where version_id=v.id
    except select shop_id,owner_id,current_cap,future_cap,active_count,excess_count from public.plan_notice_audience()
  ) then raise exception 'Audience changed; prepare and approve a new version'; end if;
  if exists(select 1 from public.plan_notice_recipients r join public.plan_notice_versions w on w.id=r.version_id
    where w.state='queued' and r.superseded_at is null and r.shop_id in (select shop_id from public.plan_notice_recipients where version_id=v.id)
      and exists(select 1 from public.shops s where s.id=r.shop_id and s.owner_id=r.owner_id)) then
    raise exception 'Existing notice requires review';
  end if;
  update public.plan_notice_recipients r set superseded_at=now() from public.plan_notice_versions w
    where w.id=r.version_id and w.state='queued' and r.superseded_at is null
      and r.shop_id in (select shop_id from public.plan_notice_recipients where version_id=v.id)
      and not public.plan_notice_valid(r.id) and (w.start_on <= (now() at time zone 'Europe/Sofia')::date
        or not exists(select 1 from public.shops s where s.id=r.shop_id and s.owner_id=r.owner_id));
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


create function public.admin_queue_service_notice_checked(p_key uuid,p_actor uuid,p_reason text,p_justification text,p_audience text,p_users uuid[],p_subject text,p_body text,p_html text,p_expected integer)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
  result:=public.admin_queue_service_notice(p_key,p_actor,p_reason,p_justification,p_audience,p_users,p_subject,p_body,p_html);
  if p_expected is null or (result->>'count')::integer<>p_expected then raise exception 'Audience changed'; end if;
  return result;
end $$;
revoke all on function public.admin_queue_service_notice_checked(uuid,uuid,text,text,text,uuid[],text,text,text,integer) from public,anon,authenticated;
grant execute on function public.admin_queue_service_notice_checked(uuid,uuid,text,text,text,uuid[],text,text,text,integer) to service_role;

create function public.admin_create_contract_email(p_actor uuid,p_intro text,p_start date,p_end date,p_rows jsonb,p_subject text,p_body text)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v uuid;
begin
  if coalesce(length(p_subject),0) not between 1 and 150 or p_subject ~ E'[\\r\\n]'
    or coalesce(length(p_body),0) not between 1 and 12000 then raise exception 'Invalid message'; end if;
  if p_end is null or p_end<p_start+30 or p_end>p_start+365 then raise exception 'Invalid period'; end if;
  v:=public.plan_notice_create(p_actor,p_intro,p_start,p_rows);
  update public.plan_notice_versions set end_on=p_end,message_subject=p_subject,message_body=p_body where id=v;
  return v;
end $$;
revoke all on function public.admin_create_contract_email(uuid,text,date,date,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.admin_create_contract_email(uuid,text,date,date,jsonb,text,text) to service_role;
notify pgrst,'reload schema';
commit;
