-- Prepared follow-up only. Requires separate authorization.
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

create function public.guard_order_state() returns trigger
language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
declare
  field text;
  fields text[] := array[
    'id','status','completed_at','created_at','tracking_number','buyer_id','shop_id','listing_id',
    'listing_title','listing_price','listing_image','quantity','total_amount','payment_method',
    'stripe_payment_intent_id','platform_fee','seller_amount','shipping_address','buyer_phone','needs_invoice'
  ];
begin
  if current_user not in ('anon','authenticated') then return new; end if;
  if tg_op = 'INSERT' then
    -- The deployed checkout still inserts new offline orders with the buyer session.
    if new.status is distinct from 'new' or new.payment_method is null
      or new.payment_method not in ('cod','in_person')
      or new.completed_at is not null or new.tracking_number is not null
      or new.stripe_payment_intent_id is not null or new.platform_fee is not null or new.seller_amount is not null
    then
      raise exception 'Статусът и платените поръчки се управляват от платформата' using errcode = '42501';
    end if;
  else
    foreach field in array fields loop
      if (to_jsonb(new) -> field) is distinct from (to_jsonb(old) -> field) then
        raise exception 'Статусът и платежните данни се управляват от платформата' using errcode = '42501';
      end if;
    end loop;
  end if;
  return new;
end $$;

revoke execute on function public.guard_order_state() from public,anon,authenticated;
create trigger guard_order_state before insert or update on public.orders
  for each row execute function public.guard_order_state();
notify pgrst,'reload schema';
commit;
