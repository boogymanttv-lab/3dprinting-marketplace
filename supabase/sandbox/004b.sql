-- ONLY on an empty, isolated Sandbox Supabase after the project's migrations.
begin;
do $$
begin
  if coalesce(nullif(current_setting('printingbg.supabase_project_ref',true),''),'local') !~ '^(local|[a-z]{20})$'
    or current_setting('printingbg.supabase_project_ref',true) = 'gyzjiwuaczfjrkztwjzm'
    or exists(select from auth.users)
    or coalesce(current_setting('printingbg.sandbox_account',true),'') !~ '^acct_[A-Za-z0-9]+$'
    or exists(select from public.profiles) or exists(select from public.shops)
    or exists(select from public.orders) or exists(select from public.credit_transactions)
    or exists(select from public.plans where coalesce(stripe_price_id,stripe_price_id_monthly,stripe_price_id_yearly) is not null)
    then raise exception 'Expected empty Sandbox and explicit account'; end if;
end $$;

create table public.billing_sandbox (singleton boolean primary key default true check(singleton), platform text not null, supabase_project_ref text);
insert into public.billing_sandbox(platform,supabase_project_ref)
  values(current_setting('printingbg.sandbox_account'),nullif(current_setting('printingbg.supabase_project_ref',true),''));

alter table public.plans add column fee_bps integer not null default 1000 check(fee_bps between 0 and 10000);
update public.plans p set price_monthly=v.price, price_yearly=null, max_listings=v.cap,
  description=v.label, features=jsonb_build_array(v.label)
from (values ('free',0,3,'3 активни обяви'), ('pro',9.90,25,'25 активни обяви'),
             ('business',24.90,null,'Неограничени обяви')) v(id,price,cap,label)
where p.id=v.id;
create unique index billing_sellers on public.shops(stripe_connect_account_id);
create unique index billing_order_pi on public.orders(stripe_payment_intent_id);

create table public.billing_checkouts (
  id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),
  kind text not null check(kind in ('order_payment','subscription','credits_topup')),
  user_id uuid not null references public.profiles(id), shop_id uuid references public.shops(id),
  account_id text, customer text, plan_id text references public.plans(id), price_id text,
  attempt uuid, unique(user_id,attempt),
  session_id text unique, subscription text unique, intent text unique, charge text unique,
  amount integer not null check(amount between 50 and 99999999),
  fee integer not null default 0 check(fee between 0 and amount),
  state text not null default 'pending' check(state in ('pending','expired','failed','paid','canceled')),
  billing_status text, last_event bigint not null default 0, payload jsonb not null,
  check((kind='order_payment')=(account_id is not null)),
  check(kind='order_payment' or fee=0),
  check(kind='subscription' or shop_id is not null),
  check(kind<>'subscription' or (customer is not null and price_id is not null and plan_id is not null and plan_id in ('pro','business')))
);
create unique index billing_single_subscription on public.billing_checkouts(user_id)
  where kind='subscription' and state in ('pending','paid');
create unique index billing_reserved_slug on public.billing_checkouts((payload->>'slug'))
  where kind='subscription' and state='pending';

create table public.billing_events (
  account text not null, event_id text not null, event_type text not null, created bigint not null,
  ref uuid references public.billing_checkouts(id), snapshot jsonb not null,
  primary key(account,event_id)
);
-- One current snapshot per charge/fee/dispute/invoice. Never sum cumulative webhook deltas.
create table public.billing_objects (
  account text not null, object_id text not null, ref uuid not null references public.billing_checkouts(id),
  created bigint not null, snapshot jsonb not null, primary key(account,object_id)
);
alter table public.billing_sandbox enable row level security;
alter table public.billing_checkouts enable row level security;
alter table public.billing_events enable row level security;
alter table public.billing_objects enable row level security;
revoke all on public.billing_sandbox,public.billing_checkouts,public.billing_events,public.billing_objects from public,anon,authenticated;
grant select on public.billing_sandbox to service_role;
grant select,insert,update on public.billing_checkouts,public.billing_events,public.billing_objects to service_role;

-- Lock the shop before counting, even on a direct PostgREST activation.
create function public.billing_listing_limit() returns trigger language plpgsql security definer
set search_path=public,pg_temp as $$
declare cap integer;
begin
  if new.is_request_order or not new.is_active then return new; end if;
  if tg_op='UPDATE' and old.is_active and not old.is_request_order and old.shop_id=new.shop_id then return new; end if;
  select p.max_listings into strict cap from public.shops s join public.plans p on p.id =
    case when s.plan_expires_at<=now() or s.plan_starts_at>now() then 'free' else s.plan_id end
    where s.id=new.shop_id for update of s;
  if cap is not null and (select count(*) from public.listings where shop_id=new.shop_id
      and is_active and not is_request_order and id<>new.id)>=cap then
    raise exception 'Достигнат е лимитът за активни обяви.'; end if;
  return new;
end $$;
create trigger billing_limit before insert or update of is_active,is_request_order,shop_id on public.listings
  for each row execute function public.billing_listing_limit();

revoke insert on public.orders, public.order_items from public,anon,authenticated;
revoke insert,update,delete on public.plans from public,anon,authenticated;

-- Client-issued writes may not mint paid privileges, card orders or private offer exemptions.
create function public.billing_guard() returns trigger language plpgsql set search_path=public,pg_temp as $$
declare fields text[]; k text;
begin
  if tg_table_name='shops' and tg_op='UPDATE' then
    if old.stripe_subscription_id is not null and new.stripe_subscription_id is not null
      and (new.plan_id is distinct from old.plan_id or new.billing_interval is distinct from old.billing_interval)
      then raise exception 'Active subscription'; end if;
  end if;
  if current_user not in ('authenticated','anon') then return new; end if;
  if tg_table_name='profiles' then
    fields:=array['role','id'];
  elsif tg_table_name='shops' then
    fields:=array['owner_id','plan_id','plan_expires_at','plan_starts_at','billing_interval','stripe_customer_id',
        'stripe_subscription_id','stripe_connect_account_id','stripe_connect_onboarded','stripe_connect_charges_enabled','stripe_connect_payouts_enabled'];
    if tg_op='INSERT' then
      if new.plan_id is distinct from 'free' or new.stripe_customer_id is not null or new.stripe_subscription_id is not null
        or new.billing_interval is not null or new.plan_expires_at is not null or new.plan_starts_at is not null
        or new.stripe_connect_account_id is not null or new.stripe_connect_onboarded
        or new.stripe_connect_charges_enabled or new.stripe_connect_payouts_enabled then raise exception 'Protected plan'; end if;
    end if;
  elsif tg_table_name='listings' then
    fields:=array['is_request_order','shop_id'];
    if tg_op='INSERT' and new.is_request_order then raise exception 'Protected offer'; end if;
  else
    fields:=array['payment_method','stripe_payment_intent_id','platform_fee','seller_amount','buyer_id','shop_id',
                  'listing_id','listing_price','quantity','total_amount'];
    if tg_op='INSERT' and (new.payment_method='card' or new.stripe_payment_intent_id is not null) then
      raise exception 'Protected payment'; end if;
  end if;
  if tg_op='UPDATE' then
    foreach k in array fields loop
      if (to_jsonb(old)->k) is distinct from (to_jsonb(new)->k) then raise exception 'Protected field %',k; end if;
    end loop;
  end if;
  return new;
end $$;
create trigger billing_guard before update on public.profiles for each row execute function public.billing_guard();
create trigger billing_guard before insert or update on public.shops for each row execute function public.billing_guard();
create trigger billing_guard before insert or update on public.listings for each row execute function public.billing_guard();
create trigger billing_guard before insert or update on public.orders for each row execute function public.billing_guard();

create function public.billing_reservation() returns trigger language plpgsql security definer
set search_path=public,pg_temp as $$
begin
  perform 1 from public.profiles where id=new.owner_id for update;
  perform pg_advisory_xact_lock(hashtextextended(new.slug, 0));
  if exists(select from public.billing_checkouts where kind='subscription' and state='pending'
    and ((user_id=new.owner_id and shop_id is null) or payload->>'slug'=new.slug)) then
    raise exception 'Pending checkout'; end if;
  return new;
end $$;
create trigger billing_reserved before insert or update of slug on public.shops
  for each row execute function public.billing_reservation();

-- Use the same lock order as shop creation to reserve a new owner's slug.
create function public.billing_reserve_draft() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
  if new.kind='subscription' and new.shop_id is null then
    perform 1 from public.profiles where id=new.user_id for update;
    perform pg_advisory_xact_lock(hashtextextended(new.payload->>'slug', 0));
    if exists(select from public.shops where owner_id=new.user_id or slug=new.payload->>'slug') then
      raise exception 'Shop already exists' using errcode='23505'; end if;
  end if;
  return new;
end $$;
create trigger billing_draft before insert on public.billing_checkouts
  for each row execute function public.billing_reserve_draft();

create function public.apply_billing_event(p_account text,p_event text,p_type text,p_created bigint,p_ref uuid,p_data jsonb)
returns void language plpgsql set search_path=public,pg_temp as $$
declare
  b public.billing_checkouts%rowtype;
  v jsonb; action text:=p_data->>'action'; oid uuid; sid uuid; sub text:=p_data->>'subscription';
  period_end timestamptz;
begin
  select * into strict b from public.billing_checkouts where id=p_ref for update;
  if p_account is distinct from coalesce(b.account_id,(select platform from public.billing_sandbox))
     or b.amount is distinct from (p_data->>'amount')::integer or p_data->>'currency' is distinct from 'eur'
     or b.session_id is null or b.session_id is distinct from (p_data->>'session')
     then raise exception 'Invalid billing binding'; end if;
  insert into public.billing_events values(p_account,p_event,p_type,p_created,p_ref,p_data) on conflict do nothing;
  if not found then return; end if;
  if p_data->>'object_id' is not null then
    insert into public.billing_objects as o values(p_account,p_data->>'object_id',b.id,p_created,p_data)
      on conflict(account,object_id) do update set snapshot=excluded.snapshot,created=excluded.created
      where o.ref=excluded.ref and o.created<=excluded.created;
  end if;
  if action='observe' or b.state in ('canceled','expired') then return; end if;
  if action in ('failed','expired') then
    update public.billing_checkouts set state=action where id=b.id and state='pending';
    return;
  end if;
  v:=b.payload;
  if b.kind='subscription' then
    if sub is null or (b.subscription is not null and b.subscription<>sub)
       or b.price_id is distinct from (p_data->>'price') or b.customer is distinct from (p_data->>'customer')
       then raise exception 'Subscription mismatch'; end if;
    if p_created<b.last_event and action not in ('cancel','activate') then return; end if;
    if action='cancel' then
      update public.shops set plan_id='free',billing_interval=null,plan_starts_at=null,plan_expires_at=null,
        stripe_subscription_id=null where id=b.shop_id and owner_id=b.user_id and stripe_subscription_id=sub;
      update public.billing_checkouts set state='canceled',subscription=sub,billing_status='canceled' where id=b.id;
      return;
    end if;
    if b.state='failed' then raise exception 'Review failed subscription'; end if;
    update public.billing_checkouts set subscription=sub, billing_status=p_data->>'status',
      last_event=greatest(last_event,p_created) where id=b.id;
    if action='delinquent' then return; end if;
    period_end:=to_timestamp((p_data->>'until')::bigint);
    if action is distinct from 'activate' or period_end is null or period_end<=now() then raise exception 'Invalid term'; end if;
    update public.billing_checkouts set state='paid' where id=b.id;
    sid:=b.shop_id;
    if sid is null then
      insert into public.shops(owner_id,name,slug,description,city,phone,company_name,eik,vat_number,company_address)
        values(b.user_id,v->>'name',v->>'slug',v->>'description',v->>'city',v->>'phone',v->>'company_name',
               v->>'eik',v->>'vat_number',v->>'company_address') returning id into sid;
      update public.billing_checkouts set shop_id=sid where id=b.id;
    end if;
    update public.shops set plan_id=b.plan_id,billing_interval='monthly',stripe_customer_id=b.customer,
      stripe_subscription_id=sub,plan_starts_at=null,plan_expires_at=case when stripe_subscription_id=sub
        then greatest(plan_expires_at,period_end) else period_end end
      where id=sid and owner_id=b.user_id and (stripe_subscription_id is null or stripe_subscription_id=sub);
    if not found then raise exception 'Subscription owner changed'; end if;
    return;
  end if;
  if action is distinct from 'pay' or p_data->>'intent' is null or p_data->>'charge' is null
    or b.fee is distinct from (p_data->>'fee')::integer then raise exception 'Unverified payment'; end if;
  if b.state='paid' then
    if b.intent<>p_data->>'intent' then raise exception 'Duplicate intent'; end if;
    return;
  end if;
  if b.kind='credits_topup' then
    if not public.add_credits(b.user_id,(v->>'credits')::integer,'topup','Зареждане на кредити',b.session_id)
      then raise exception 'Duplicate topup'; end if;
  else
    if (v->>'unit')::integer*(v->>'quantity')::integer<>b.amount or not exists(
      select from public.shops where id=b.shop_id and stripe_connect_account_id=b.account_id)
      then raise exception 'Order mismatch'; end if;
    insert into public.orders(listing_id,shop_id,buyer_id,listing_title,listing_price,listing_image,quantity,total_amount,
      payment_method,buyer_phone,stripe_payment_intent_id,platform_fee,seller_amount,shipping_address,needs_invoice,status)
      values((v->>'listing_id')::uuid,b.shop_id,b.user_id,v->>'title',(v->>'unit')::integer/100.0,v->>'image',
        (v->>'quantity')::integer,b.amount/100.0,'card',v->>'phone',p_data->>'intent',b.fee/100.0,
        (b.amount-b.fee)/100.0,v->'shipping',(v->>'needs_invoice')::boolean,'new') returning id into oid;
    insert into public.order_items(order_id,listing_id,listing_title,listing_price,listing_image,quantity)
      select id,listing_id,listing_title,listing_price,listing_image,quantity from public.orders where id=oid;
  end if;
  update public.billing_checkouts set state='paid',intent=p_data->>'intent',charge=p_data->>'charge' where id=b.id;
end $$;
revoke all on function public.apply_billing_event(text,text,text,bigint,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.apply_billing_event(text,text,text,bigint,uuid,jsonb) to service_role;
commit;
