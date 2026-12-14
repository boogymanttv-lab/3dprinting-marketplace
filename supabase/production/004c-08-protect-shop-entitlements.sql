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

create function public.guard_shop_entitlements() returns trigger
language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
declare
  field text;
  fields text[] := array[
    'id','owner_id','plan_id','plan_starts_at','plan_expires_at','billing_interval','is_active','total_sales',
    'stripe_customer_id','stripe_subscription_id','stripe_connect_account_id','stripe_connect_onboarded',
    'stripe_connect_charges_enabled','stripe_connect_payouts_enabled'
  ];
begin
  if current_user not in ('anon','authenticated') then return new; end if;
  if tg_op = 'INSERT' then
    if new.plan_id is distinct from 'free' or new.plan_starts_at is not null or new.plan_expires_at is not null
      or new.billing_interval is not null or new.is_active is distinct from true
      or new.total_sales is distinct from 0
      or new.stripe_customer_id is not null or new.stripe_subscription_id is not null
      or new.stripe_connect_account_id is not null or new.stripe_connect_onboarded is distinct from false
      or new.stripe_connect_charges_enabled is distinct from false or new.stripe_connect_payouts_enabled is distinct from false
    then
      raise exception 'Избраният план и платежните данни се управляват от платформата' using errcode = '42501';
    end if;
  else
    foreach field in array fields loop
      if (to_jsonb(new) -> field) is distinct from (to_jsonb(old) -> field) then
        raise exception 'Планът и платежните данни се управляват от платформата' using errcode = '42501';
      end if;
    end loop;
  end if;
  return new;
end $$;

revoke execute on function public.guard_shop_entitlements() from public,anon,authenticated;
create trigger guard_shop_entitlements before insert or update on public.shops
  for each row execute function public.guard_shop_entitlements();
notify pgrst,'reload schema';
commit;
