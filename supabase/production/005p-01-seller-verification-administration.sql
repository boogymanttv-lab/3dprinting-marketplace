-- Seller verification administration. Review and approve before Production application.
-- No declarations are published, rules enabled, or messages sent by this migration.
begin;

create or replace function public.seller_verification_admin_config(
  p_actor uuid, p_action text, p_body text default null,
  p_id uuid default null, p_form boolean default false, p_confirmation boolean default false
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v integer; d uuid; active_id uuid;
begin
  if p_actor is null or not exists (
    select 1 from public.profiles where id = p_actor and role = 'super_admin'
      and not coalesce(is_deactivated, false)
  ) then raise exception 'forbidden'; end if;
  -- Serialize version allocation, publication and settings changes.
  lock table public.legal_declarations in share row exclusive mode;
  select id into active_id from public.legal_declarations
    where kind = 'seller_type' and locale = 'bg' and active
    order by version desc limit 1;
  if p_action = 'draft' then
    if p_body is null or length(trim(p_body)) not between 20 and 20000 then raise exception 'invalid_body'; end if;
    select coalesce(max(version), 0) + 1 into v from public.legal_declarations where kind = 'seller_type' and locale = 'bg';
    insert into public.legal_declarations(kind, version, locale, body, active)
      values ('seller_type', v, 'bg', trim(p_body), false) returning id into d;
  elsif p_action = 'publish' then
    select version into v from public.legal_declarations
      where id = p_id and kind = 'seller_type' and locale = 'bg' and not active;
    if not found or (active_id is not null and v <= (select version from public.legal_declarations where id = active_id))
      then raise exception 'invalid_version'; end if;
    update public.legal_declarations set active = false where kind = 'seller_type' and locale = 'bg' and active;
    update public.legal_declarations set active = true, effective_from = now() where id = p_id;
    d := p_id;
  elsif p_action = 'settings' then
    if (p_form or p_confirmation) and active_id is null then raise exception 'no_active_declaration'; end if;
    if p_confirmation and not p_form then raise exception 'form_required'; end if;
    update public.legal_rules set enabled = p_form, updated_at = now(), updated_by = p_actor where key = 'seller_type_form';
    update public.legal_rules set enabled = p_confirmation,
      config = config || '{"notice_basis":"delivered","window_days":30,"reminder_days":[15,7,1]}'::jsonb,
      updated_at = now(), updated_by = p_actor where key = 'seller_confirmation';
    if not found then raise exception 'missing_rule'; end if;
  else raise exception 'invalid_action'; end if;
  perform public.audit_record(p_actor, 'super_admin', 'seller.verification_config', 'legal_declaration',
    d::text, 'ok', jsonb_build_object('action', p_action, 'version', v, 'form', p_form, 'confirmation', p_confirmation));
  return jsonb_build_object('id', d, 'version', v);
end $$;
revoke all on function public.seller_verification_admin_config(uuid,text,text,uuid,boolean,boolean) from public, anon, authenticated;
grant execute on function public.seller_verification_admin_config(uuid,text,text,uuid,boolean,boolean) to service_role;

-- Only the current active Bulgarian seller declaration may be accepted.
-- A changed declaration returns a previously confirmed profile to review without restricting the shop.
create or replace function public.seller_declare(p_shop uuid, p_type text, p_trader boolean, p_declaration uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); hid uuid; current_id uuid;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if p_type is null or p_type not in ('hobbyist','trader_individual','trader_company')
     or p_trader is null or ((p_type = 'hobbyist') = p_trader) then raise exception 'invalid_seller_type'; end if;
  if not exists (select 1 from public.shops where id = p_shop and owner_id = uid) then raise exception 'not_shop_owner'; end if;
  select id into current_id from public.legal_declarations
    where kind = 'seller_type' and locale = 'bg' and active order by version desc limit 1;
  if current_id is null or current_id <> p_declaration or p_declaration is null
    or not coalesce((select enabled from public.legal_rules where key = 'seller_type_form'), false)
    then raise exception 'no_active_declaration'; end if;
  if p_trader and not exists (select 1 from public.shop_private where shop_id = p_shop
    and nullif(trim(legal_name),'') is not null and nullif(trim(legal_address),'') is not null
    and nullif(trim(tin),'') is not null and nullif(trim(contact_email),'') is not null)
    then raise exception 'incomplete_private_details'; end if;
  perform 1 from public.seller_profiles where shop_id = p_shop for update;
  select id into hid from public.seller_declarations where shop_id = p_shop and user_id = uid
    and declaration_id = p_declaration and seller_type = p_type and declared_trader = p_trader
    order by created_at desc limit 1;
  if exists (select 1 from public.seller_profiles where shop_id = p_shop and declaration_id = p_declaration
    and seller_type = p_type and declared_trader = p_trader) and hid is not null then return hid; end if;
  insert into public.seller_declarations(shop_id,user_id,declaration_id,seller_type,declared_trader)
    values(p_shop,uid,p_declaration,p_type,p_trader) returning id into hid;
  update public.seller_profiles set seller_type = p_type, declared_trader = p_trader,
    declaration_id = p_declaration, declared_at = now(), updated_at = now(),
    verification_status = case when verification_status = 'confirmed' then 'pending' else verification_status end
    where shop_id = p_shop;
  return hid;
end $$;
revoke all on function public.seller_declare(uuid,text,boolean,uuid) from public, anon;
grant execute on function public.seller_declare(uuid,text,boolean,uuid) to authenticated;
commit;
