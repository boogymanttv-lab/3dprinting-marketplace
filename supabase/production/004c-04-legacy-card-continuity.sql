-- SUPERSEDED by Mission 004C.14 (single-account cutover). The old Maistorix account has no
-- 3DPrintingBG payments, so apply_legacy_card_order is never called. Skip this migration.
-- Legacy platform receipts use their original local columns and do not enter the v2 stock pipeline.
begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$ begin
  if not exists (select from public.billing_live_configuration where singleton and
      project_ref=current_setting('printingbg.supabase_project_ref',true) and
      platform=current_setting('printingbg.live_account',true) and
      legacy_platform=current_setting('printingbg.legacy_account',true)) then
    raise exception 'Expected verified Production and reconciled legacy account';
  end if;
end $$;

create function public.apply_legacy_card_order(p_ref text,p_order jsonb) returns uuid
language plpgsql set search_path=public,pg_temp as $$
declare request public.orders := jsonb_populate_record(null::public.orders,p_order);
declare oid uuid;
begin
  if p_ref is null or p_ref !~ '^pi_[A-Za-z0-9]+$' or request.quantity is null or request.quantity<=0
    or request.listing_price*request.quantity is distinct from request.total_amount
    or request.platform_fee+request.seller_amount is distinct from request.total_amount
    or not exists(select from public.listings where id=request.listing_id and shop_id=request.shop_id) then
    raise exception 'Invalid legacy order binding';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_ref,0));
  if exists(select from public.billing_checkouts where intent=p_ref)
    or exists(select from public.orders where stripe_payment_intent_id=p_ref) then return null; end if;
  insert into public.orders(listing_id,shop_id,buyer_id,listing_title,listing_price,listing_image,quantity,total_amount,
    payment_method,buyer_phone,stripe_payment_intent_id,platform_fee,seller_amount,shipping_address,needs_invoice,status)
  values(request.listing_id,request.shop_id,request.buyer_id,request.listing_title,request.listing_price,
    request.listing_image,request.quantity,request.total_amount,'card',request.buyer_phone,p_ref,
    request.platform_fee,request.seller_amount,request.shipping_address,request.needs_invoice,'new')
  returning id into oid;
  insert into public.order_items(order_id,listing_id,listing_title,listing_price,listing_image,quantity)
    values(oid,request.listing_id,request.listing_title,request.listing_price,request.listing_image,request.quantity);
  return oid;
end $$;
revoke all on function public.apply_legacy_card_order(text,jsonb) from public,anon,authenticated;
grant execute on function public.apply_legacy_card_order(text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
