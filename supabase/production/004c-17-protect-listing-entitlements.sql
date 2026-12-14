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


create function public.guard_listing_entitlements() returns trigger
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
begin
  if current_user not in ('authenticated','anon') then return new; end if;
  if tg_op='INSERT' then
    if new.is_request_order is distinct from false or new.promo_rank is distinct from 0
      or new.promo_until is not null then
      raise exception 'Protected listing entitlements' using errcode='42501';
    end if;
  elsif new.id is distinct from old.id or new.shop_id is distinct from old.shop_id
    or new.is_request_order is distinct from old.is_request_order
    or new.promo_rank is distinct from old.promo_rank or new.promo_until is distinct from old.promo_until then
    raise exception 'Protected listing entitlements' using errcode='42501';
  end if;
  return new;
end $$;
revoke execute on function public.guard_listing_entitlements() from public,anon,authenticated;
create trigger guard_listing_entitlements before insert or update on public.listings
  for each row execute function public.guard_listing_entitlements();
commit;
