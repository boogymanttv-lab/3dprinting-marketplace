-- Additive stock reservations for the isolated Stripe Sandbox.
begin;
do $$
begin
  if not exists (select from public.billing_sandbox where singleton and
      (supabase_project_ref is null or supabase_project_ref = 'hyhystfcjefqafteuhlo')) then
    raise exception 'Unexpected Sandbox database';
  end if;
  -- Resolve in-flight checkouts before transferring the availability invariant.
  if exists (select from public.billing_checkouts where kind='order_payment' and state='pending') then
    raise exception 'Reconcile existing in-flight card checkouts first';
  end if;
end $$;

alter table public.billing_checkouts add column stock_listing_id uuid references public.listings(id);
alter table public.billing_checkouts add column stock_units integer check(stock_units > 0);
create index billing_pending_stock on public.billing_checkouts(stock_listing_id)
  where kind='order_payment' and state='pending';
alter table public.listings add constraint listings_nonnegative_stock check(quantity >= 0) not valid;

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
  if new.quantity is distinct from old.quantity and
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
  if parent.payment_method='card' then return new; end if;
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
    total_amount,payment_method,buyer_phone,shipping_address,needs_invoice,status)
  values(request.shop_id,request.buyer_id,request.listing_id,request.listing_title,request.listing_price,
    request.listing_image,request.quantity,request.total_amount,request.payment_method,request.buyer_phone,
    request.shipping_address,request.needs_invoice,'new') returning * into inserted;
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

notify pgrst,'reload schema';
commit;
