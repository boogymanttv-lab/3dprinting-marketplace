-- 004c.1.1. Apply with psql ON_ERROR_STOP after a successful rehearsal and explicit approval.
begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    or coalesce(current_setting('printingbg.live_account',true),'') !~ '^acct_[A-Za-z0-9]+$'
    or coalesce(current_setting('printingbg.legacy_account',true),'') !~ '^acct_[A-Za-z0-9]+$'
    or current_setting('printingbg.live_account') in (current_setting('printingbg.legacy_account'),'acct_1UhCsLPRwYpkvvAO')
    or to_regclass('public.billing_sandbox') is not null then
    raise exception 'Expected verified Production and distinct Live and legacy accounts';
  end if;
end $$;

create table public.billing_live_configuration (
  singleton boolean primary key default true check(singleton),
  platform text not null, legacy_platform text not null,
  project_ref text not null check(project_ref='gyzjiwuaczfjrkztwjzm'),
  check(platform<>legacy_platform)
);
insert into public.billing_live_configuration(platform,legacy_platform,project_ref)
values(current_setting('printingbg.live_account'),current_setting('printingbg.legacy_account'),
       current_setting('printingbg.supabase_project_ref'));

-- Preview catalog. Existing plans, credits, and Stripe columns remain as they are.
create table public.billing_live_offers (
  id text primary key references public.plans(id), amount integer not null check(amount>=0),
  max_listings integer check(max_listings>0), approved boolean not null default false
);
insert into public.billing_live_offers(id,amount,max_listings)
values('free',0,3),('pro',990,25),('business',2490,null);
alter table public.billing_live_offers enable row level security;
revoke all on public.billing_live_offers from public,anon,authenticated,service_role;
grant select on public.billing_live_offers to service_role;

alter table public.shops
  add column stripe_live_customer_id text,
  add column stripe_live_subscription_id text,
  add column stripe_live_connect_account_id text,
  add column stripe_live_connect_onboarded boolean not null default false,
  add column stripe_live_connect_charges_enabled boolean not null default false,
  add column stripe_live_connect_payouts_enabled boolean not null default false,
  add column billing_live_plan_id text references public.billing_live_offers(id),
  add column billing_live_plan_until timestamptz;
create unique index billing_live_sellers on public.shops(stripe_live_connect_account_id)
  where stripe_live_connect_account_id is not null;

alter table public.orders add column stripe_v2_order boolean not null default false;
create unique index billing_live_order_pi on public.orders(stripe_payment_intent_id)
  where stripe_v2_order;
-- Add only permissions required by the new service-role paths. Retain all
-- existing table grants and RLS policies for the marketplace.
grant usage on schema public to service_role;
grant select on public.shops,public.profiles,public.plans,public.listings,public.orders,public.order_items,
  public.credit_transactions to service_role;
grant update (stripe_live_customer_id,stripe_live_subscription_id,stripe_live_connect_account_id,
  stripe_live_connect_onboarded,stripe_live_connect_charges_enabled,stripe_live_connect_payouts_enabled,
  billing_live_plan_id,billing_live_plan_until) on public.shops to service_role;
grant insert on public.orders,public.order_items to service_role;
grant update (quantity) on public.listings to service_role;

create table public.billing_checkouts (
  id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),
  kind text not null check(kind in ('order_payment','subscription','credits_topup')),
  user_id uuid not null references public.profiles(id), shop_id uuid references public.shops(id),
  account_id text, customer text, plan_id text references public.plans(id), price_id text,
  attempt uuid, unique(user_id,attempt),
  session_id text unique check(session_id like 'cs_live\_%' escape '\'), subscription text unique, intent text unique, charge text unique,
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
alter table public.billing_live_configuration enable row level security;
alter table public.billing_checkouts enable row level security;
alter table public.billing_events enable row level security;
alter table public.billing_objects enable row level security;
revoke all on public.billing_live_configuration,public.billing_checkouts,public.billing_events,public.billing_objects from public,anon,authenticated,service_role;
grant select on public.billing_live_configuration to service_role;
grant select,insert,update on public.billing_checkouts,public.billing_events,public.billing_objects to service_role;


-- Preserve legacy write grants and policies. Protect only new fields, plus the old
-- payment references on new orders so an ordinary client cannot forge a receipt.
create function public.guard_live_billing_fields() returns trigger
language plpgsql set search_path=public,pg_temp as $$
declare fields text[]; field text;
begin
  if current_user not in ('authenticated','anon') then return new; end if;
  if tg_table_name='shops' then
    fields:=array['stripe_live_customer_id','stripe_live_subscription_id','stripe_live_connect_account_id',
      'stripe_live_connect_onboarded','stripe_live_connect_charges_enabled','stripe_live_connect_payouts_enabled',
      'billing_live_plan_id','billing_live_plan_until'];
    if tg_op='INSERT' and (new.stripe_live_customer_id is not null or new.stripe_live_subscription_id is not null
      or new.stripe_live_connect_account_id is not null or new.stripe_live_connect_onboarded
      or new.stripe_live_connect_charges_enabled or new.stripe_live_connect_payouts_enabled
      or new.billing_live_plan_id is not null or new.billing_live_plan_until is not null) then
      raise exception 'Protected Live shop billing';
    end if;
  else
    fields:=array['stripe_v2_order','payment_method','stripe_payment_intent_id','platform_fee','seller_amount',
      'buyer_id','shop_id','listing_id','listing_price','quantity','total_amount'];
    if tg_op='INSERT' and (new.stripe_v2_order or new.payment_method='card') then
      raise exception 'Protected card order';
    end if;
  end if;
  if tg_op='UPDATE' then
    foreach field in array fields loop
      if (to_jsonb(old)->field) is distinct from (to_jsonb(new)->field) then
        raise exception 'Protected billing field %',field;
      end if;
    end loop;
  end if;
  return new;
end $$;
create trigger guard_live_billing before insert or update on public.shops
for each row execute function public.guard_live_billing_fields();
create trigger guard_live_billing before insert or update on public.orders
for each row execute function public.guard_live_billing_fields();
revoke all on function public.guard_live_billing_fields() from public,anon,authenticated;

-- A verified paid pilot offer cannot reduce legacy rights. When it ends, the
-- pre-existing entitlement rules apply again, with no deactivation or backfill.
create function public.live_listing_cap(p_shop uuid) returns table(max_listings integer)
language sql stable security definer set search_path=public,pg_temp as $$
  select case when p.max_listings is null then null
    when s.billing_live_plan_until>now() and s.stripe_live_subscription_id is not null
      then case when o.max_listings is null then null else greatest(p.max_listings,o.max_listings) end
    else p.max_listings end
  from public.shops s join public.plans p on p.id =
    case when s.plan_expires_at<=now() or s.plan_starts_at>now() then 'free' else s.plan_id end
  left join public.billing_live_offers o on o.id=s.billing_live_plan_id
  where s.id=p_shop and (s.owner_id=auth.uid() or current_setting('role') in ('service_role','none'))
$$;
revoke all on function public.live_listing_cap(uuid) from public,anon,authenticated,service_role;
grant execute on function public.live_listing_cap(uuid) to service_role,authenticated;
create function public.enforce_live_listing_limit() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare cap integer; enrolled boolean;
begin
  if new.is_request_order or not new.is_active then return new; end if;
  if tg_op='UPDATE' and old.is_active and not old.is_request_order and old.shop_id=new.shop_id then return new; end if;
  select billing_live_plan_id is not null into enrolled from public.shops where id=new.shop_id for update;
  if not enrolled then return new; end if;
  select max_listings into strict cap from public.live_listing_cap(new.shop_id);
  if cap is not null and (select count(*) from public.listings where shop_id=new.shop_id
    and is_active and not is_request_order and id<>new.id)>=cap then
    raise exception 'Достигнат е лимитът за активни обяви.';
  end if;
  return new;
end $$;
create trigger enforce_live_listing_limit before insert or update of is_active,is_request_order,shop_id
  on public.listings for each row execute function public.enforce_live_listing_limit();
revoke all on function public.enforce_live_listing_limit() from public,anon,authenticated;
create function public.apply_billing_event(p_account text,p_event text,p_type text,p_created bigint,p_ref uuid,p_data jsonb)
returns void language plpgsql set search_path=public,pg_temp as $$
declare
  b public.billing_checkouts%rowtype;
  v jsonb; action text:=p_data->>'action'; oid uuid; sid uuid; sub text:=p_data->>'subscription';
  period_end timestamptz;
begin
  select * into strict b from public.billing_checkouts where id=p_ref for update;
  if p_account is distinct from coalesce(b.account_id,(select platform from public.billing_live_configuration))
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
      update public.shops set stripe_live_subscription_id=null, billing_live_plan_until=null
        where id=b.shop_id and owner_id=b.user_id and stripe_live_subscription_id=sub;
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
    if sid is null then raise exception 'Live pilot requires existing shop'; end if;
    update public.shops set billing_live_plan_id=b.plan_id,stripe_live_customer_id=b.customer,
      stripe_live_subscription_id=sub,billing_live_plan_until=case when stripe_live_subscription_id=sub
        then greatest(billing_live_plan_until,period_end) else period_end end
      where id=sid and owner_id=b.user_id and (stripe_live_subscription_id is null or stripe_live_subscription_id=sub);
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
      select from public.shops where id=b.shop_id and stripe_live_connect_account_id=b.account_id)
      then raise exception 'Order mismatch'; end if;
    -- Serialize with the legacy receipt RPC and reject a cross-rail PaymentIntent.
    perform pg_advisory_xact_lock(hashtextextended(p_data->>'intent',0));
    if exists(select from public.orders where stripe_payment_intent_id=p_data->>'intent' and not stripe_v2_order) then
      raise exception 'PaymentIntent already belongs to legacy';
    end if;
    insert into public.orders(listing_id,shop_id,buyer_id,listing_title,listing_price,listing_image,quantity,total_amount,
      payment_method,buyer_phone,stripe_payment_intent_id,platform_fee,seller_amount,shipping_address,needs_invoice,status,stripe_v2_order)
      values((v->>'listing_id')::uuid,b.shop_id,b.user_id,v->>'title',(v->>'unit')::integer/100.0,v->>'image',
        (v->>'quantity')::integer,b.amount/100.0,'card',v->>'phone',p_data->>'intent',b.fee/100.0,
        (b.amount-b.fee)/100.0,v->'shipping',(v->>'needs_invoice')::boolean,'new',true) returning id into oid;
    insert into public.order_items(order_id,listing_id,listing_title,listing_price,listing_image,quantity)
      select id,listing_id,listing_title,listing_price,listing_image,quantity from public.orders where id=oid;
  end if;
  update public.billing_checkouts set state='paid',intent=p_data->>'intent',charge=p_data->>'charge' where id=b.id;
end $$;
revoke all on function public.apply_billing_event(text,text,text,bigint,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.apply_billing_event(text,text,text,bigint,uuid,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
