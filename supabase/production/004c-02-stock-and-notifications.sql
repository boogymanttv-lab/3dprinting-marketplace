begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$ begin
  if not exists (select from public.billing_live_configuration where singleton and
      project_ref=current_setting('printingbg.supabase_project_ref',true) and
      platform=current_setting('printingbg.live_account',true) and
      legacy_platform=current_setting('printingbg.legacy_account',true)) then
    raise exception 'Expected verified Live billing database';
  end if;
end $$;
alter table public.orders add column billing_stock_managed boolean not null default false;
alter table public.billing_checkouts add column stock_listing_id uuid references public.listings(id);
alter table public.billing_checkouts add column stock_units integer check(stock_units > 0);
create index billing_pending_stock on public.billing_checkouts(stock_listing_id)
  where kind='order_payment' and state='pending';

create function public.billing_stock_held(p_listing uuid) returns bigint
language sql volatile security definer set search_path=public,pg_temp as $$
  select coalesce(sum(stock_units),0) from public.billing_checkouts
  where stock_listing_id=p_listing and state='pending' and kind='order_payment'
$$;
revoke all on function public.billing_stock_held(uuid) from public,anon,authenticated;

create function public.billing_reserve_stock() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare item public.listings%rowtype;
begin
  if new.kind<>'order_payment' then return new; end if;
  new.stock_listing_id := (new.payload->>'listing_id')::uuid;
  new.stock_units := (new.payload->>'quantity')::integer;
  select * into item from public.listings where id=new.stock_listing_id for update;
  -- Let the unique constraint resolve retries of a reservation already made.
  if exists(select from public.billing_checkouts where user_id=new.user_id and attempt=new.attempt) then
    return new;
  end if;
  if item.id is null or item.shop_id<>new.shop_id or item.is_active is distinct from true
    or upper(item.currency) is distinct from 'EUR' or item.quantity is null
    or new.stock_units is null or new.stock_units<=0
    or item.price*100 is distinct from (new.payload->>'unit')::integer
    or item.quantity-public.billing_stock_held(item.id)<new.stock_units then
    raise exception 'Stock or price unavailable' using errcode='P0001';
  end if;
  return new;
end $$;
create trigger billing_reserve_stock before insert on public.billing_checkouts
for each row execute function public.billing_reserve_stock();

create function public.billing_protect_stock_quantity() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.quantity is distinct from old.quantity and public.billing_stock_held(old.id)>0 and
      coalesce(new.quantity,0)<public.billing_stock_held(old.id) then
    raise exception 'Quantity includes active Checkout reservations' using errcode='P0001';
  end if;
  return new;
end $$;
create trigger billing_protect_stock before update of quantity on public.listings
for each row execute function public.billing_protect_stock_quantity();

create function public.billing_settle_stock() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.kind='order_payment' and old.state='pending' and new.state='paid' then
    update public.listings set quantity=quantity-old.stock_units
      where id=old.stock_listing_id and quantity>=old.stock_units;
    if not found then raise exception 'Missing stock for paid Checkout'; end if;
  end if;
  return new;
end $$;
create trigger billing_settle_stock after update of state on public.billing_checkouts
for each row execute function public.billing_settle_stock();

create function public.billing_guard_late_stock_payment() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.snapshot->>'action'='pay' and exists(
    select from public.billing_checkouts where id=new.ref and kind='order_payment'
    and state in ('expired','failed','canceled')
  ) then raise exception 'Paid Checkout after release requires reconciliation'; end if;
  return new;
end $$;
create trigger billing_guard_late_stock_payment before insert on public.billing_events
for each row execute function public.billing_guard_late_stock_payment();

create function public.billing_consume_offline_stock() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare parent public.orders%rowtype;
declare item public.listings%rowtype;
begin
  select * into strict parent from public.orders where id=new.order_id;
  if parent.payment_method='card' or not parent.billing_stock_managed then return new; end if;
  select * into item from public.listings where id=new.listing_id for update;
  if item.id is null or item.shop_id<>parent.shop_id or item.is_active is distinct from true
    or upper(item.currency) is distinct from 'EUR' or item.quantity is null
    or item.price is distinct from new.listing_price or new.quantity is null or new.quantity<=0
    or item.quantity-public.billing_stock_held(item.id)<new.quantity then
    raise exception 'Stock or price unavailable' using errcode='P0001';
  end if;
  update public.listings set quantity=quantity-new.quantity where id=item.id;
  return new;
end $$;
create trigger billing_consume_offline_stock before insert on public.order_items
for each row execute function public.billing_consume_offline_stock();

create function public.guard_managed_order_items() returns trigger
language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  if current_user in ('authenticated','anon') and exists (
    select from public.orders where id=new.order_id and (stripe_v2_order or billing_stock_managed)
  ) then raise exception 'Protected order items'; end if;
  return new;
end $$;
create trigger guard_managed_order_items before insert on public.order_items
for each row execute function public.guard_managed_order_items();
revoke all on function public.guard_managed_order_items() from public,anon,authenticated;

create function public.create_offline_order(p_order jsonb,p_items jsonb) returns public.orders
language plpgsql set search_path=public,pg_temp as $$
declare request public.orders := jsonb_populate_record(null::public.orders,p_order);
declare inserted public.orders;
begin
  if request.payment_method is null or request.payment_method not in ('cod','in_person')
      or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 100 then
    raise exception 'Invalid offline order';
  end if;
  insert into public.orders(shop_id,buyer_id,listing_id,listing_title,listing_price,listing_image,quantity,
    total_amount,payment_method,buyer_phone,shipping_address,needs_invoice,status,billing_stock_managed)
  values(request.shop_id,request.buyer_id,request.listing_id,request.listing_title,request.listing_price,
    request.listing_image,request.quantity,request.total_amount,request.payment_method,request.buyer_phone,
    request.shipping_address,request.needs_invoice,'new',true) returning * into inserted;
  insert into public.order_items(order_id,listing_id,listing_title,listing_price,listing_image,quantity)
    select inserted.id,i.listing_id,i.listing_title,i.listing_price,i.listing_image,i.quantity
    from jsonb_populate_recordset(null::public.order_items,p_items) i order by i.listing_id;
  return inserted;
end $$;
revoke all on function public.create_offline_order(jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.create_offline_order(jsonb,jsonb) to service_role;
revoke all on function public.billing_reserve_stock(),public.billing_protect_stock_quantity(),
  public.billing_settle_stock(),public.billing_guard_late_stock_payment(),public.billing_consume_offline_stock()
  from public,anon,authenticated;


create table public.order_notifications (
  order_id uuid references public.orders(id) on delete cascade not null,
  recipient_id uuid references public.profiles(id) on delete cascade not null,
  audience text not null check (audience in ('buyer','seller')),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  -- One durable email job per payment recipient. The worker is disabled until explicitly enabled.
  email_sent_at timestamptz,
  primary key (order_id, audience)
);
create index order_notifications_inbox on public.order_notifications(recipient_id,created_at desc);
alter table public.order_notifications enable row level security;
create policy order_notifications_read on public.order_notifications for select to authenticated
  using (recipient_id=auth.uid());
create policy order_notifications_mark on public.order_notifications for update to authenticated
  using (recipient_id=auth.uid()) with check (recipient_id=auth.uid());
revoke all on public.order_notifications from public,anon,authenticated,service_role;
grant select(order_id,recipient_id,audience,created_at,read_at),update(read_at)
  on public.order_notifications to authenticated;
grant select,update(email_sent_at) on public.order_notifications to service_role;

create function public.note_paid_order() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.stripe_v2_order and new.payment_method='card' and new.stripe_payment_intent_id is not null then
    insert into public.order_notifications(order_id,recipient_id,audience)
      values(new.id,new.buyer_id,'buyer'),
            (new.id,(select owner_id from public.shops where id=new.shop_id),'seller')
      on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function public.note_paid_order() from public,anon,authenticated;
create trigger note_paid_order after insert on public.orders
  for each row execute function public.note_paid_order();

alter table public.orders add column offline_attempt uuid;
alter table public.orders add column offline_request_hash text;
grant update (offline_attempt,offline_request_hash) on public.orders to service_role;
create unique index orders_offline_attempt_once on public.orders(buyer_id,offline_attempt)
  where offline_attempt is not null;

create function public.create_offline_order_once(p_order jsonb,p_items jsonb,p_attempt uuid,p_hash text)
returns public.orders language plpgsql set search_path=public,pg_temp as $$
declare buyer uuid := (p_order->>'buyer_id')::uuid;
declare result public.orders;
begin
  if buyer is null or p_attempt is null or p_hash is null or p_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid checkout attempt' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(buyer::text||':'||p_attempt::text,0));
  select * into result from public.orders where buyer_id=buyer and offline_attempt=p_attempt;
  if found then
    if result.offline_request_hash<>p_hash then
      raise exception 'Attempt belongs to another request' using errcode='22023';
    end if;
    return result;
  end if;
  result:=public.create_offline_order(p_order,p_items);
  update public.orders set offline_attempt=p_attempt,offline_request_hash=p_hash where id=result.id returning * into result;
  return result;
end $$;
revoke all on function public.create_offline_order_once(jsonb,jsonb,uuid,text) from public,anon,authenticated;
grant execute on function public.create_offline_order_once(jsonb,jsonb,uuid,text) to service_role;
notify pgrst,'reload schema';
commit;
