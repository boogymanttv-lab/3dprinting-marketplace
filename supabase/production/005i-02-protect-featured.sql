-- 005J D37: a seller must not give their own listing the "Промо" badge (listings.is_featured) through the direct API: promotion is a paid/admin entitlement.
-- Found by scripts/sandbox-ads-access-check.mjs: promo_rank / promo_until / is_request_order were already protected, is_featured was not.
-- Contract-only hardening of ONE trigger function; no column, row, policy or grant changes; admin/service_role paths are unaffected (the guard only applies to
-- authenticated/anon). Existing is_featured values are NOT changed. Reversible: 005i-02-rollback.sql. NOT APPLIED to Production (needs the owner's approval).
begin;
do $$
begin
  if current_setting('printingbg.supabase_project_ref', true) = 'gyzjiwuaczfjrkztwjzm'
     and coalesce(current_setting('printingbg.allow_production', true), '') <> 'yes' then
    raise exception 'Not approved for Production';
  end if;
  if to_regprocedure('public.guard_listing_entitlements()') is null then raise exception 'Missing guard_listing_entitlements (004c-17)'; end if;
end $$;
create or replace function public.guard_listing_entitlements() returns trigger
language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if tg_op = 'INSERT' then
    if new.is_request_order is distinct from false or new.promo_rank is distinct from 0
      or new.promo_until is not null or new.is_featured is distinct from false then
      raise exception 'Protected listing entitlements' using errcode = '42501';
    end if;
  elsif new.id is distinct from old.id or new.shop_id is distinct from old.shop_id
    or new.is_request_order is distinct from old.is_request_order
    or new.promo_rank is distinct from old.promo_rank or new.promo_until is distinct from old.promo_until
    or new.is_featured is distinct from old.is_featured then
    raise exception 'Protected listing entitlements' using errcode = '42501';
  end if;
  return new;
end $$;
notify pgrst, 'reload schema';
commit;
