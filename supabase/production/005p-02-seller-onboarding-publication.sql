-- REVIEW ONLY. No rule is enabled and no existing shop is changed.
begin;
set local lock_timeout = '5s';
do $$ begin
  if to_regprocedure('public.seller_verification_admin_config(uuid,text,text,uuid,boolean,boolean)') is null
    or to_regprocedure('public.seller_declare(uuid,text,boolean,uuid)') is null
  then raise exception 'Missing seller verification migration'; end if;
end $$;

alter table public.shops add column seller_onboarding_pending boolean not null default false;

-- A definer helper keeps private declaration data out of public policies.
create function public.seller_onboarding_public(p_shop uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists(select 1 from public.shops where id = p_shop and not seller_onboarding_pending)
$$;
revoke all on function public.seller_onboarding_public(uuid) from public;
grant execute on function public.seller_onboarding_public(uuid) to anon, authenticated, service_role;

create function public.seller_onboarding_valid(p_shop uuid, p_owner uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.seller_profiles sp
    join public.legal_declarations d on d.id = sp.declaration_id
    join public.seller_declarations sd on sd.shop_id = sp.shop_id and sd.user_id = p_owner
      and sd.declaration_id = d.id and sd.seller_type = sp.seller_type
      and sd.declared_trader = sp.declared_trader
    where sp.shop_id = p_shop and d.kind = 'seller_type' and d.locale = 'bg' and d.active
      and d.id = (select id from public.legal_declarations where kind = 'seller_type' and locale = 'bg'
        and active order by version desc limit 1)
      and ((sp.seller_type = 'hobbyist' and sp.declared_trader = false)
        or (sp.seller_type in ('trader_individual','trader_company') and sp.declared_trader = true
          and exists(select 1 from public.shop_private p where p.shop_id = p_shop
            and nullif(trim(p.legal_name),'') is not null and nullif(trim(p.legal_address),'') is not null
            and nullif(trim(p.tin),'') is not null and length(trim(p.tin)) <= 40
            and length(trim(p.legal_name)) <= 200 and length(trim(p.legal_address)) <= 400
            and length(trim(p.contact_email)) <= 200
            and trim(p.contact_email) ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')))
  )
$$;
revoke all on function public.seller_onboarding_valid(uuid,uuid) from public, anon, authenticated;
grant execute on function public.seller_onboarding_valid(uuid,uuid) to service_role;

-- Runs after the existing BEFORE guards. Browser inserts retain their normal
-- entitlement checks before this trigger turns the new shop into a draft.
create function public.guard_seller_onboarding() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.seller_onboarding_pending := coalesce((select enabled from public.legal_rules
      where key = 'require_seller_declaration'), false);
    if new.seller_onboarding_pending then new.is_active := false; end if;
  else
    if current_user in ('anon','authenticated') and
      (new.seller_onboarding_pending is distinct from old.seller_onboarding_pending
       or (old.seller_onboarding_pending and new.owner_id is distinct from old.owner_id))
    then raise exception 'onboarding_state_protected' using errcode = '42501'; end if;
    if old.seller_onboarding_pending then
      if new.owner_id is distinct from old.owner_id or new.id is distinct from old.id
        then raise exception 'onboarding_owner_protected' using errcode = '42501'; end if;
      if not new.seller_onboarding_pending or new.is_active is distinct from false then
        if new.seller_onboarding_pending or new.is_active is distinct from true
          or not public.seller_onboarding_valid(old.id, old.owner_id)
        then raise exception 'seller_declaration_required' using errcode = '42501'; end if;
      end if;
    end if;
    -- Pending may only be set on insert.
    if not old.seller_onboarding_pending and new.seller_onboarding_pending
      then raise exception 'onboarding_state_protected' using errcode = '42501'; end if;
  end if;
  return new;
end $$;
revoke all on function public.guard_seller_onboarding() from public, anon, authenticated;
create trigger zz_guard_seller_onboarding before insert or update on public.shops
  for each row execute function public.guard_seller_onboarding();

-- The original public policy exposes all shops, including inactive ones.
create policy seller_onboarding_hide_drafts on public.shops as restrictive for select to anon, authenticated
  using (not seller_onboarding_pending or public.is_shop_owner(id));
create or replace view public.shops_public as
select s.id, s.slug, s.name, s.description, s.logo_url, s.banner_url, s.city, s.phone, s.website, s.company_name, s.eik,
  s.rating, s.review_count, s.total_sales, s.is_active, s.created_at, s.verified_at, s.top_at, s.stripe_connect_charges_enabled,
  case when (select enabled from public.legal_rules where key = 'show_seller_badge') then sp.seller_type end as seller_type,
  case when (select enabled from public.legal_rules where key = 'show_seller_badge') then sp.declared_trader end as declared_trader
from public.shops s left join public.seller_profiles sp on sp.shop_id = s.id
where not s.seller_onboarding_pending;

-- Active listings cannot be inserted, moved or reactivated for a draft shop.
create function public.guard_draft_shop_listing() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.is_active and not public.seller_onboarding_public(new.shop_id) then
    raise exception 'seller_onboarding_pending' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.guard_draft_shop_listing() from public, anon, authenticated;
create trigger guard_draft_shop_listing before insert or update on public.listings
  for each row execute function public.guard_draft_shop_listing();

create function public.seller_onboarding_publish(p_shop uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare u uuid := auth.uid(); s public.shops;
begin
  select * into s from public.shops where id = p_shop and owner_id = u for update;
  if not found or u is null then raise exception 'not_shop_owner' using errcode = '42501'; end if;
  if not s.seller_onboarding_pending then return; end if;
  if not public.seller_onboarding_valid(s.id, u) then
    raise exception 'seller_declaration_required' using errcode = '42501'; end if;
  update public.shops set seller_onboarding_pending = false, is_active = true where id = s.id;
end $$;
revoke all on function public.seller_onboarding_publish(uuid) from public, anon;
grant execute on function public.seller_onboarding_publish(uuid) to authenticated, service_role;

-- Separate explicit administrative switch. Existing shops are never enrolled.
create function public.seller_onboarding_set_required(p_actor uuid, p_required boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists(select 1 from public.profiles where id = p_actor and role = 'super_admin'
    and not coalesce(is_deactivated,false)) then raise exception 'forbidden'; end if;
  if p_required and (not coalesce((select enabled from public.legal_rules where key = 'seller_type_form'), false)
    or not exists(select 1 from public.legal_declarations where kind = 'seller_type' and locale = 'bg' and active))
    then raise exception 'active_declaration_required'; end if;
  update public.legal_rules set enabled = p_required, updated_at = now(), updated_by = p_actor
    where key = 'require_seller_declaration';
  if not found then raise exception 'missing_rule'; end if;
  perform public.audit_record(p_actor, 'super_admin', 'seller.onboarding_required', 'legal_declaration',
    null, 'ok', jsonb_build_object('required',p_required));
end $$;
revoke all on function public.seller_onboarding_set_required(uuid,boolean) from public, anon, authenticated;
grant execute on function public.seller_onboarding_set_required(uuid,boolean) to service_role;

-- Do not strand pending sellers by switching off the form while required.
create function public.guard_required_seller_form() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.key = 'seller_type_form' and not new.enabled and exists (
    select 1 from public.legal_rules where key = 'require_seller_declaration' and enabled
  ) then raise exception 'disable_seller_requirement_first'; end if;
  return new;
end $$;
revoke all on function public.guard_required_seller_form() from public, anon, authenticated;
create trigger guard_required_seller_form before update on public.legal_rules
  for each row execute function public.guard_required_seller_form();
notify pgrst, 'reload schema';
commit;
