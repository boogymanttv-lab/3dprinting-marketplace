begin;
set local lock_timeout='5s';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
     or to_regclass('public.billing_sandbox') is not null then
    raise exception 'Unexpected project';
  end if;
  if exists(select 1 from pg_db_role_setting s cross join lateral unnest(s.setconfig) c
    where c like 'pgrst.db_pre_request=%' and (s.setrole=0 or s.setrole='authenticator'::regrole)
      and (s.setdatabase=0 or s.setdatabase=(select oid from pg_database where datname=current_database()))) then
    raise exception 'Existing PostgREST hook must be preserved';
  end if;
end $$;

create table public.admin_account_closures (
  subject_id uuid primary key,
  actor_id uuid not null,
  reason text not null check(length(btrim(reason)) between 10 and 500),
  created_at timestamptz not null default now(),
  auth_deleted_at timestamptz,
  billing_checked_at timestamptz,
  storage_checked_at timestamptz,
  finished_at timestamptz
);
alter table public.admin_account_closures enable row level security;
revoke all on public.admin_account_closures from public,anon,authenticated,service_role;
grant select on public.admin_account_closures to service_role;

create function public.admin_account_token_allowed() returns boolean language sql stable security definer
set search_path=pg_catalog,public as $$
  select not exists(select 1 from public.admin_account_closures where subject_id=auth.uid())
$$;
revoke all on function public.admin_account_token_allowed() from public,anon,authenticated;
grant execute on function public.admin_account_token_allowed() to authenticated,service_role;

create function public.admin_account_token_check() returns void language plpgsql
set search_path=pg_catalog,public as $$
begin
  if current_user='authenticated' and not public.admin_account_token_allowed() then
    raise exception 'Account closed' using errcode='42501';
  end if;
end $$;
revoke all on function public.admin_account_token_check() from public,anon,authenticated;
grant execute on function public.admin_account_token_check() to anon,authenticated,service_role;
alter role authenticator set pgrst.db_pre_request='public.admin_account_token_check';

create policy closed_account_no_storage on storage.objects as restrictive for all to authenticated
using ((select public.admin_account_token_allowed()))
with check ((select public.admin_account_token_allowed()));

-- Realtime evaluates RLS outside the PostgREST hook.
do $$
declare relation record;
begin
  for relation in
    select schemaname,tablename from pg_publication_tables where pubname='supabase_realtime' and schemaname='public'
    union select 'public','messages' where to_regclass('public.messages') is not null
    union select 'realtime','messages' where to_regclass('realtime.messages') is not null
  loop
    if not exists(select 1 from pg_class where oid=to_regclass(format('%I.%I',relation.schemaname,relation.tablename)) and relrowsecurity) then
      raise exception 'Realtime relation without RLS';
    end if;
    execute format('create policy closed_account_no_realtime on %I.%I as restrictive for all to authenticated using ((select public.admin_account_token_allowed())) with check ((select public.admin_account_token_allowed()))',relation.schemaname,relation.tablename);
  end loop;
end $$;

create function public.admin_account_closure_preview(p_subject uuid) returns jsonb language sql stable security definer
set search_path=pg_catalog,public as $$
  with shops as (select id,stripe_subscription_id,stripe_live_subscription_id from public.shops where owner_id=p_subject),
  orders as (select status from public.orders where buyer_id=p_subject or shop_id in (select id from shops)),
  subscriptions as (
    select subscription from public.billing_subscriptions where (user_id=p_subject or shop_id in (select id from shops))
      and status not in ('canceled','incomplete_expired') and ended_at is null
    union select stripe_live_subscription_id from shops where stripe_live_subscription_id is not null
    union select stripe_subscription_id from shops where stripe_subscription_id is not null
  )
  select jsonb_build_object(
    'shops',(select count(*) from shops),
    'listings',(select count(*) from public.listings where shop_id in (select id from shops)),
    'open_orders',(select count(*) from orders where status::text not in ('completed','cancelled')),
    'closed_orders',(select count(*) from orders where status::text in ('completed','cancelled')),
    'subscriptions',(select count(*) from subscriptions),
    'active_subscriptions',(select count(*) from public.billing_subscriptions
       where (user_id=p_subject or shop_id in (select id from shops)) and ended_at is null
         and status in ('active','trialing','past_due','unpaid','paused')),
    'ads',(select count(*) from public.ad_campaigns where owner_id=p_subject or shop_id in (select id from shops)),
    'ai',(select count(*) from public.studio_operations where owner_id=p_subject),
    'pending_finance',(select count(*) from public.billing_checkouts where (user_id=p_subject or shop_id in (select id from shops)) and state='pending')
      +(select count(*) from public.studio_purchases where owner_id=p_subject and state in ('checkout_pending','paid','dispatching','running','review','refund_pending'))
      +(select count(*) from public.commission_charges where shop_id in (select id from shops) and reconcile_needed),
    'closure',(select to_jsonb(c)-'reason'-'actor_id'-'subject_id' from public.admin_account_closures c where subject_id=p_subject)
  )
$$;

create function public.admin_account_close_begin(p_actor uuid,p_subject uuid,p_reason text) returns boolean language plpgsql security definer
set search_path=pg_catalog,public as $$
declare target_role text; auth_role text; metadata jsonb; shop_ids uuid[];
begin
  perform 1 from public.profiles where id in (p_actor,p_subject) or role='super_admin' order by id for update;
  if p_actor is null or p_subject is null or p_actor=p_subject or not exists(
    select 1 from public.profiles where id=p_actor and role='super_admin' and not coalesce(is_deactivated,false) and admin_suspended is not true
  ) then raise exception 'Account closure denied' using errcode='42501'; end if;
  if exists(select 1 from public.admin_account_closures where subject_id=p_subject) then return false; end if;
  select role into target_role from public.profiles where id=p_subject;
  select role,raw_app_meta_data into auth_role,metadata from auth.users where id=p_subject and deleted_at is null for update;
  if target_role is null or auth_role is distinct from 'authenticated' or (target_role='super_admin' and (select count(*) from public.profiles where role='super_admin' and not coalesce(is_deactivated,false) and admin_suspended is not true)<=1)
    or coalesce(metadata->>'system_account','false') in ('true','1')
    or coalesce(metadata->>'protected_account','false') in ('true','1') then
    raise exception 'Account protected or unavailable' using errcode='42501';
  end if;
  insert into public.admin_account_closures(subject_id,actor_id,reason) values(p_subject,p_actor,btrim(p_reason));
  update auth.users set banned_until=now()+interval '100 years' where id=p_subject;
  delete from auth.sessions where user_id=p_subject;
  select coalesce(array_agg(id),'{}') into shop_ids from public.shops where owner_id=p_subject;
  update public.profiles set email='erased-'||p_subject::text||'@deleted.invalid',
    full_name='Изтрит потребител',phone=null,city=null,avatar_url=null,role='user',
    is_deactivated=true,admin_suspended=true,deactivated_at=now(),lifecycle_shop_paused=false where id=p_subject;
  update public.shops set name='Изтрит магазин',slug='deleted-'||id::text,description=null,logo_url=null,banner_url=null,
    city=null,phone=null,website=null,company_name=null,eik=null,vat_number=null,company_address=null,is_active=false where id=any(shop_ids);
  update public.listings set is_active=false,hidden_reason='account_erased',hidden_at=now() where shop_id=any(shop_ids);
  update public.ad_campaigns set status='paused',updated_at=now()
    where (owner_id=p_subject or shop_id=any(shop_ids)) and status in ('scheduled','active');
  with changes as (
    select id,to_jsonb(a) old_value from public.admin_privileges a where owner_id=p_subject and revoked_at is null for update
  ), revoked as (
    update public.admin_privileges a set revoked_at=now(),revoked_by=p_actor from changes c where a.id=c.id
    returning a.id,c.old_value,to_jsonb(a) new_value
  )
  insert into public.admin_privilege_history(privilege_id,actor,action,reason,old_value,new_value)
  select id,p_actor,'revoke','Окончателно закриване на акаунт',old_value,new_value from revoked;
  -- Keep assigned jobs and their evidence available; close only the subject's unassigned public requests.
  with closed_requests as (
    update public.requests set status='cancelled' where buyer_id=p_subject and status='open' returning id
  )
  update public.request_ops set moderation='hidden',closed_reason='cancelled',updated_at=now()
    where request_id in (select id from closed_requests);
  update public.marketing_campaign_recipients set state='skipped',lease_token=null,lease_until=null
    where user_id=p_subject and state='pending' and first_attempt_at is null;
  delete from public.addresses where user_id=p_subject;
  delete from public.favorites where user_id=p_subject;
  delete from public.saved_searches where user_id=p_subject;
  delete from public.shop_follows where user_id=p_subject;
  delete from public.growth_referral_codes where user_id=p_subject;
  delete from public.growth_referrals where referrer_id=p_subject or referred_id=p_subject;
  if public.marketing_opted_in(p_subject) then
    insert into public.consent_records(subject_id,purpose,decision,text_version,source)
    values(p_subject,'marketing_email','withdrawn','account-closure-013','account');
  end if;
  perform public.audit_record(p_actor,'super_admin','admin.account.close','users',p_subject::text,'ok','{}');
  return true;
end $$;

-- Existing paid records can still reconcile, while public visibility stays disabled.
create function public.admin_closed_account_visibility() returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
begin
  if tg_table_name='profiles' then
    if exists(select 1 from public.admin_account_closures where subject_id=new.id) then
      new.is_deactivated:=true;new.admin_suspended:=true;new.role:='user';new.lifecycle_shop_paused:=false;
    end if;
  elsif tg_table_name='shops' then
    if exists(select 1 from public.admin_account_closures where subject_id=new.owner_id) then new.is_active:=false; end if;
  elsif tg_table_name='listings' then
    if exists(select 1 from public.shops s join public.admin_account_closures c on c.subject_id=s.owner_id where s.id=new.shop_id) then
      new.is_active:=false;new.hidden_reason:='account_erased';
    end if;
  elsif new.status in ('scheduled','active') and exists(
    select 1 from public.admin_account_closures c where c.subject_id=new.owner_id
      or exists(select 1 from public.shops s where s.id=new.shop_id and s.owner_id=c.subject_id)
  ) then new.status:='paused';
  end if;
  return new;
end $$;
create trigger admin_closed_profile_visibility before update on public.profiles
for each row execute function public.admin_closed_account_visibility();
create trigger admin_closed_shop_visibility before insert or update on public.shops
for each row execute function public.admin_closed_account_visibility();
create trigger admin_closed_listing_visibility before insert or update on public.listings
for each row execute function public.admin_closed_account_visibility();
create trigger admin_closed_ad_visibility before insert or update on public.ad_campaigns
for each row execute function public.admin_closed_account_visibility();

-- Reject new purchases by a closed account. Existing billing rows stay writable by reconciliation.
create function public.admin_closed_account_no_purchase() returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
declare subject uuid;
begin
  if tg_table_name='billing_checkouts' then subject:=new.user_id; else subject:=new.owner_id; end if;
  if exists(select 1 from public.admin_account_closures where subject_id=subject) then
    raise exception 'Account closed' using errcode='42501';
  end if;
  return new;
end $$;
create trigger admin_closed_billing_checkout before insert on public.billing_checkouts
for each row execute function public.admin_closed_account_no_purchase();
create trigger admin_closed_studio_purchase before insert on public.studio_purchases
for each row execute function public.admin_closed_account_no_purchase();

create function public.admin_account_close_step(p_actor uuid,p_subject uuid,p_step text,p_ok boolean) returns boolean
language plpgsql security definer set search_path=pg_catalog,public as $$
declare closure public.admin_account_closures;
begin
  if p_step not in ('auth','billing','storage') or not exists(
    select 1 from public.profiles where id=p_actor and role='super_admin' and not coalesce(is_deactivated,false) and admin_suspended is not true
  ) then raise exception 'Account closure denied' using errcode='42501'; end if;
  select * into closure from public.admin_account_closures where subject_id=p_subject for update;
  if not found then raise exception 'Closure missing'; end if;
  if (p_step='auth' and closure.auth_deleted_at is not null)
    or (p_step='billing' and closure.billing_checked_at is not null)
    or (p_step='storage' and closure.storage_checked_at is not null) then return closure.finished_at is not null; end if;
  if p_step='auth' and p_ok and exists(select 1 from auth.users where id=p_subject and deleted_at is null) then
    raise exception 'Auth deletion not confirmed';
  end if;
  if p_ok then
    update public.admin_account_closures set
      auth_deleted_at=case when p_step='auth' then now() else auth_deleted_at end,
      billing_checked_at=case when p_step='billing' then now() else billing_checked_at end,
      storage_checked_at=case when p_step='storage' then now() else storage_checked_at end
    where subject_id=p_subject returning * into closure;
    if closure.auth_deleted_at is not null and closure.billing_checked_at is not null and closure.storage_checked_at is not null then
      update public.admin_account_closures set finished_at=now() where subject_id=p_subject;
    end if;
  end if;
  perform public.audit_record(p_actor,'super_admin','admin.account.close.'||p_step,'users',p_subject::text,
    case when p_ok then 'ok' else 'error' end,'{}');
  return closure.auth_deleted_at is not null and closure.billing_checked_at is not null and closure.storage_checked_at is not null;
end $$;

revoke all on function public.admin_account_closure_preview(uuid),public.admin_account_close_begin(uuid,uuid,text),
  public.admin_account_close_step(uuid,uuid,text,boolean),public.admin_closed_account_visibility(),public.admin_closed_account_no_purchase() from public,anon,authenticated;
grant execute on function public.admin_account_closure_preview(uuid),public.admin_account_close_begin(uuid,uuid,text),
  public.admin_account_close_step(uuid,uuid,text,boolean) to service_role;
notify pgrst,'reload config';
notify pgrst,'reload schema';
commit;
