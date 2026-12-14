-- Separate authorization repair. Apply only after Production review and approval.
begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    or to_regclass('public.billing_sandbox') is not null
    or not exists (
      select from pg_catalog.pg_proc p
      where p.oid = pg_catalog.to_regprocedure('public.accept_request_offer(uuid)')
        and p.prorettype = 'uuid'::regtype
        and pg_catalog.pg_get_userbyid(p.proowner) = 'postgres'
    ) then
    raise exception 'Expected verified Production and the postgres-owned request offer function';
  end if;
end $$;

create or replace function public.accept_request_offer(p_offer_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  v_offer public.request_offers%rowtype;
  v_request public.requests%rowtype;
  v_listing_id uuid;
begin
  if actor_id is null then
    raise exception 'Необходим е вход' using errcode = '42501';
  end if;

  select * into v_offer from public.request_offers where id = p_offer_id for update;
  if v_offer.id is null then
    raise exception 'Офертата не е намерена';
  end if;

  select * into v_request from public.requests where id = v_offer.request_id for update;
  if v_request.id is null then
    raise exception 'Заявката не е намерена';
  end if;

  if v_request.buyer_id is distinct from actor_id then
    raise exception 'Нямаш право да приемеш тази оферта' using errcode = '42501';
  end if;

  if v_request.status <> 'open' then
    raise exception 'Заявката вече е възложена или затворена';
  end if;

  if v_offer.status <> 'pending' then
    raise exception 'Офертата вече не е активна';
  end if;

  insert into public.listings (
    shop_id, category_id, title, description, price, currency,
    quantity, condition, images, city, is_active, is_request_order
  ) values (
    v_offer.shop_id, v_request.category_id,
    v_request.title,
    coalesce(v_offer.message, '') || case when v_offer.message is not null then E'\n\n' else '' end
      || 'Изработено по заявка: ' || v_request.description
      || case when v_request.quantity is not null then E'\nКоличество: ' || v_request.quantity || ' бр.' else '' end,
    v_offer.price, coalesce(v_offer.currency, 'EUR'),
    1, 'new',
    case when v_request.image_url is not null then array[v_request.image_url] else '{}' end,
    v_request.city, true, true
  ) returning id into v_listing_id;

  update public.request_offers set listing_id = v_listing_id, status = 'accepted' where id = p_offer_id;
  update public.request_offers set status = 'declined' where request_id = v_request.id and id <> p_offer_id and status = 'pending';
  update public.requests set status = 'assigned', accepted_offer_id = p_offer_id, updated_at = now() where id = v_request.id;

  return v_listing_id;
end;
$$;

revoke execute on function public.accept_request_offer(uuid) from public,anon,service_role;
grant execute on function public.accept_request_offer(uuid) to authenticated;
do $$
begin
  if has_function_privilege('anon','public.accept_request_offer(uuid)','EXECUTE')
    or has_function_privilege('service_role','public.accept_request_offer(uuid)','EXECUTE')
    or not has_function_privilege('authenticated','public.accept_request_offer(uuid)','EXECUTE') then
    raise exception 'Unexpected request offer grants';
  end if;
end $$;
notify pgrst,'reload schema';
commit;
