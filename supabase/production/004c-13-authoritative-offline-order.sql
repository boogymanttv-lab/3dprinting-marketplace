-- Prepared follow-up only; requires separate Production approval.
begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    or to_regclass('public.billing_sandbox') is not null then
    raise exception 'Expected verified Production';
  end if;
end $$;


-- Add the trusted writer first. Close the direct client path only after the new
-- checkout is published and verified; that is the separate cutover in 004c-14.
create table public.offline_order_receipts (
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  attempt uuid not null,
  request_hash text not null,
  order_id uuid not null references public.orders(id) on delete cascade,
  primary key (buyer_id,attempt)
);
alter table public.offline_order_receipts enable row level security;
revoke all on public.offline_order_receipts from public,anon,authenticated,service_role;
grant select,insert on public.offline_order_receipts to service_role;

create function public.place_verified_offline_order(p_order jsonb,p_items jsonb,p_attempt uuid,p_hash text)
returns table(order_id uuid,created boolean)
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare
  request public.orders := jsonb_populate_record(null::public.orders,p_order);
  item record;
  receipt public.offline_order_receipts%rowtype;
  first_listing public.listings%rowtype;
  listing public.listings%rowtype;
  verified jsonb := '[]'::jsonb;
  item_count integer;
  total_quantity integer := 0;
  total_amount numeric := 0;
  result_id uuid;
begin
  if request.buyer_id is null or request.shop_id is null or p_attempt is null or p_hash is null
    or p_hash !~ '^[a-f0-9]{64}$' or request.payment_method is null
    or request.payment_method not in ('cod','in_person') or jsonb_typeof(p_items) is distinct from 'array'
  then raise exception 'Invalid offline order' using errcode='22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended(request.buyer_id::text||':'||p_attempt::text,0));
  select * into receipt from public.offline_order_receipts r
    where r.buyer_id=request.buyer_id and r.attempt=p_attempt;
  if found then
    if receipt.request_hash<>p_hash then raise exception 'Different order attempt' using errcode='22023'; end if;
    return query select receipt.order_id,false;
    return;
  end if;

  item_count := jsonb_array_length(p_items);
  if item_count not between 1 and 100 or item_count is distinct from (
    select count(distinct i.listing_id)::integer
    from jsonb_to_recordset(p_items) i(listing_id uuid,quantity integer)
    where i.quantity between 1 and 999999
  ) then raise exception 'Invalid offline items' using errcode='22023'; end if;
  if not exists (
    select 1 from public.shops s where s.id=request.shop_id and s.is_active and s.owner_id<>request.buyer_id
  ) then raise exception 'Shop unavailable' using errcode='22023'; end if;

  for item in select * from jsonb_to_recordset(p_items) i(listing_id uuid,quantity integer,listing_price numeric)
    order by i.listing_id
  loop
    select * into listing from public.listings l where l.id=item.listing_id for update;
    if not found or listing.is_active is distinct from true or listing.shop_id is distinct from request.shop_id
      or upper(listing.currency) is distinct from 'EUR' or listing.price is null or listing.price<=0
      or listing.price is distinct from item.listing_price
      or listing.quantity is null or item.quantity>listing.quantity then
      raise exception 'Stock or price unavailable' using errcode='P0001';
    end if;
    if listing.is_request_order and not exists (
      select 1 from public.request_offers o join public.requests r on r.id=o.request_id
      where o.listing_id=listing.id and o.shop_id=request.shop_id and o.status='accepted'
        and r.buyer_id=request.buyer_id and r.accepted_offer_id=o.id and r.status='assigned'
    ) then raise exception 'Request order unavailable' using errcode='22023'; end if;
    if listing.id=request.listing_id then first_listing:=listing; end if;
    total_quantity := total_quantity+item.quantity;
    total_amount := total_amount+listing.price*item.quantity;
    verified := verified || jsonb_build_array(jsonb_build_object(
      'listing_id',listing.id,'listing_title',listing.title,'listing_price',listing.price,
      'listing_image',listing.images[1],'quantity',item.quantity
    ));
    update public.listings set quantity=quantity-item.quantity where id=listing.id;
  end loop;
  if first_listing.id is null or total_amount>99999999.99 then
    raise exception 'Invalid order summary' using errcode='22023';
  end if;

  insert into public.orders(shop_id,buyer_id,listing_id,listing_title,listing_price,listing_image,quantity,
    total_amount,payment_method,buyer_phone,shipping_address,needs_invoice,status)
  values(request.shop_id,request.buyer_id,first_listing.id,
    first_listing.title||case when item_count>1 then ' + още '||(item_count-1)::text else '' end,
    first_listing.price,first_listing.images[1],total_quantity,total_amount,request.payment_method,
    request.buyer_phone,request.shipping_address,request.needs_invoice,'new') returning id into result_id;

  insert into public.order_items(order_id,listing_id,listing_title,listing_price,listing_image,quantity)
    select result_id,i.listing_id,i.listing_title,i.listing_price,i.listing_image,i.quantity
    from jsonb_populate_recordset(null::public.order_items,verified) i;
  insert into public.offline_order_receipts values (request.buyer_id,p_attempt,p_hash,result_id);
  return query select result_id,true;
end $$;
revoke execute on function public.place_verified_offline_order(jsonb,jsonb,uuid,text) from public,anon,authenticated;
grant execute on function public.place_verified_offline_order(jsonb,jsonb,uuid,text) to service_role;
notify pgrst,'reload schema';
commit;
