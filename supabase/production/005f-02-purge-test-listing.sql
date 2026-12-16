-- Mission 005F: Production SQL 02 (protected purge of confirmed TEST listings). NOT APPLIED. Run only after the owner's explicit approval.
-- Additive: one audit table and two functions callable ONLY by the service role (the application calls them only for super_admin).
-- NOTHING is deleted by applying this file. No foreign key is changed and no ON DELETE CASCADE is added or used as a bypass:
-- every dependent row is deleted explicitly, in order, inside one transaction (all or nothing).
--
-- Safety rules enforced inside the database (not only in the UI):
--   * the actor must be an active super_admin;
--   * a preview (admin_listing_purge_plan) lists every affected record and every blocker, deleting nothing;
--   * records of other accounts block the purge unless the super_admin explicitly declares those accounts as their own TEST accounts
--     (p_test_accounts, shown in the preview with masked e-mails; the declaration is stored in the audit snapshot);
--   * the purge refuses when ANY blocker exists: Stripe/billing checkouts, card or Stripe-paid orders, credit entries that reference
--     the listing or its orders, orders/conversations/reviews/requests belonging to someone other than the shop owner, orders that
--     also contain other listings, accepted request offers;
--   * the caller must pass the exact confirmation text 'ИЗТРИЙ <first 8 characters of the listing id>';
--   * a row in listing_purge_log keeps who, when and a snapshot of what was removed.
begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    or to_regclass('public.billing_sandbox') is not null then
    raise exception 'Expected the verified Production project';
  end if;
  if to_regclass('public.listings') is null or to_regclass('public.orders') is null or to_regclass('public.billing_checkouts') is null then
    raise exception 'Missing prerequisite tables';
  end if;
end $$;

create table if not exists public.listing_purge_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  actor_id uuid not null,
  listing_id uuid not null,
  listing_title text,
  shop_id uuid,
  snapshot jsonb not null
);
alter table public.listing_purge_log enable row level security;
revoke all on public.listing_purge_log from public, anon, authenticated;
grant select, insert on public.listing_purge_log to service_role;

create or replace function public.admin_listing_purge_plan(p_actor uuid, p_listing uuid, p_test_accounts uuid[] default '{}')
returns jsonb
language plpgsql
security definer
set search_path = 'public', 'pg_temp'
as $$
declare
  l record; owner uuid; b text[] := '{}';
  order_ids uuid[]; conv_ids uuid[]; offer_ids uuid[]; review_ids uuid[];
  o_list jsonb; c_list jsonb; r_list jsonb; f_list jsonb;
  parties jsonb; n_items int; n_msgs int; n_fav int; n_notif int; n_notif2 int; n_receipts int; n_service int;
begin
  if not exists(select 1 from public.profiles where id = p_actor and role = 'super_admin' and coalesce(is_deactivated, false) = false) then
    raise exception 'Only an active super_admin can use this procedure' using errcode = '42501';
  end if;
  select li.id, li.title, li.price, li.currency, li.shop_id, li.is_active, li.moderation_status, li.archived_at, li.created_at into l
    from public.listings li where li.id = p_listing;
  if not found then return jsonb_build_object('found', false, 'blockers', jsonb_build_array('Обявата не е намерена.')); end if;
  select s.owner_id into owner from public.shops s where s.id = l.shop_id;

  -- financial / Stripe records tied to the listing
  if exists(select 1 from public.billing_checkouts where stock_listing_id = p_listing) then
    b := array_append(b, 'Има платежни (billing) записи, свързани с обявата.'::text);
  end if;

  select coalesce(array_agg(distinct x), '{}') into order_ids from (
    select id as x from public.orders where listing_id = p_listing
    union select order_id from public.order_items where listing_id = p_listing) q;

  if exists(select 1 from public.orders where id = any(order_ids) and buyer_id is distinct from owner and not (buyer_id = any(p_test_accounts))) then
    b := array_append(b, 'Има поръчки на други потребители (чужди поръчки).'::text);
  end if;
  if exists(select 1 from public.orders where id = any(order_ids) and shop_id is distinct from l.shop_id) then
    b := array_append(b, 'Има поръчки към друг магазин.'::text);
  end if;
  if exists(select 1 from public.orders where id = any(order_ids) and (stripe_payment_intent_id is not null or payment_method = 'card')) then
    b := array_append(b, 'Има поръчки с картово/Stripe плащане.'::text);
  end if;
  if exists(select 1 from public.order_items where order_id = any(order_ids) and listing_id is distinct from p_listing) then
    b := array_append(b, 'Има поръчки, които съдържат и други обяви.'::text);
  end if;
  if exists(select 1 from public.credit_transactions where ref = p_listing::text or ref = any(select x::text from unnest(order_ids) x)) then
    b := array_append(b, 'Има кредитни записи, свързани с обявата или поръчките ѝ.'::text);
  end if;

  select coalesce(array_agg(id), '{}') into conv_ids from public.conversations where listing_id = p_listing;
  if exists(select 1 from public.conversations where id = any(conv_ids) and buyer_id is distinct from owner and not (buyer_id = any(p_test_accounts))) then
    b := array_append(b, 'Има разговори с други потребители.'::text);
  end if;

  select coalesce(array_agg(id), '{}') into review_ids from public.reviews where listing_id = p_listing or order_id = any(order_ids);
  if exists(select 1 from public.reviews where id = any(review_ids) and reviewer_id is distinct from owner and not (reviewer_id = any(p_test_accounts))) then
    b := array_append(b, 'Има ревюта от други потребители.'::text);
  end if;

  select coalesce(array_agg(id), '{}') into offer_ids from public.request_offers where listing_id = p_listing;
  if exists(select 1 from public.requests where accepted_offer_id = any(offer_ids)) then
    b := array_append(b, 'Има приета оферта, свързана с обявата.'::text);
  end if;
  if exists(select 1 from public.request_offers o join public.requests r on r.id = o.request_id where o.id = any(offer_ids) and r.buyer_id is distinct from owner and not (r.buyer_id = any(p_test_accounts))) then
    b := array_append(b, 'Има оферти по чужди заявки.'::text);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'status', status, 'total_amount', total_amount, 'payment_method', payment_method, 'buyer_is_owner', buyer_id is not distinct from owner, 'created_at', created_at) order by created_at), '[]') into o_list from public.orders where id = any(order_ids);
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'buyer_is_owner', buyer_id is not distinct from owner, 'created_at', created_at) order by created_at), '[]') into c_list from public.conversations where id = any(conv_ids);
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'rating', rating, 'reviewer_is_owner', reviewer_id is not distinct from owner)), '[]') into r_list from public.reviews where id = any(review_ids);
  -- every account other than the shop owner that appears in the records (so the super_admin can see who they are and,
  -- explicitly, declare an account a TEST account of their own; undeclared accounts always block)
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'email_masked', left(coalesce(pr.email, ''), 2) || '***' || coalesce(substring(pr.email from '@.*$'), ''), 'declared_test', u.id = any(p_test_accounts))), '[]') into parties
    from (select buyer_id as id from public.orders where id = any(order_ids)
          union select buyer_id from public.conversations where id = any(conv_ids)
          union select reviewer_id from public.reviews where id = any(review_ids)
          union select r.buyer_id from public.request_offers o join public.requests r on r.id = o.request_id where o.id = any(offer_ids)) u
    left join public.profiles pr on pr.id = u.id
    where u.id is not null and u.id is distinct from owner;
  select count(*) into n_items from public.order_items where order_id = any(order_ids);
  select count(*) into n_msgs from public.messages where conversation_id = any(conv_ids);
  select count(*) into n_fav from public.favorites where listing_id = p_listing;
  select count(*) into n_notif from public.order_status_notifications where order_id = any(order_ids);
  select count(*) into n_notif2 from public.order_notifications where order_id = any(order_ids);
  select count(*) into n_receipts from public.offline_order_receipts where order_id = any(order_ids);
  select count(*) into n_service from public.service_orders where listing_id = p_listing;

  return jsonb_build_object(
    'found', true,
    'listing', jsonb_build_object('id', l.id, 'title', l.title, 'price', l.price, 'currency', l.currency, 'shop_id', l.shop_id, 'owner_id', owner, 'is_active', l.is_active, 'moderation_status', l.moderation_status, 'archived_at', l.archived_at, 'created_at', l.created_at),
    'will_delete', jsonb_build_object('listing', 1, 'orders', o_list, 'order_items', n_items, 'order_status_notifications', n_notif, 'order_notifications', n_notif2, 'offline_order_receipts', n_receipts,
      'conversations', c_list, 'messages', n_msgs, 'reviews', r_list, 'request_offers', coalesce(array_length(offer_ids, 1), 0), 'favorites', n_fav),
    'kept_but_detached', jsonb_build_object('service_orders', n_service),
    'other_accounts', parties,
    'confirmation', 'ИЗТРИЙ ' || left(p_listing::text, 8),
    'blockers', to_jsonb(b)
  );
end $$;

create or replace function public.admin_listing_purge(p_actor uuid, p_listing uuid, p_confirm text, p_test_accounts uuid[] default '{}')
returns jsonb
language plpgsql
security definer
set search_path = 'public', 'pg_temp'
as $$
declare
  plan jsonb; order_ids uuid[]; conv_ids uuid[]; deleted jsonb; n int;
begin
  perform 1 from public.listings where id = p_listing for update;
  plan := public.admin_listing_purge_plan(p_actor, p_listing, p_test_accounts);
  if not coalesce((plan->>'found')::boolean, false) then raise exception 'Обявата не е намерена.' using errcode = 'P0002'; end if;
  if jsonb_array_length(plan->'blockers') > 0 then
    raise exception 'Изтриването е блокирано: %', plan->'blockers' using errcode = 'P0001';
  end if;
  if p_confirm is distinct from (plan->>'confirmation') then
    raise exception 'Липсва или е грешно потвърждението.' using errcode = 'P0001';
  end if;

  select coalesce(array_agg(distinct x), '{}') into order_ids from (
    select id as x from public.orders where listing_id = p_listing
    union select order_id from public.order_items where listing_id = p_listing) q;
  select coalesce(array_agg(id), '{}') into conv_ids from public.conversations where listing_id = p_listing;

  -- explicit, ordered deletes of the already-previewed rows only
  delete from public.messages where conversation_id = any(conv_ids);
  delete from public.conversations where id = any(conv_ids);
  delete from public.reviews where listing_id = p_listing or order_id = any(order_ids);
  delete from public.request_offers where listing_id = p_listing;
  delete from public.offline_order_receipts where order_id = any(order_ids);
  delete from public.order_status_notifications where order_id = any(order_ids);
  delete from public.order_notifications where order_id = any(order_ids);
  delete from public.order_items where order_id = any(order_ids);
  delete from public.orders where id = any(order_ids);
  delete from public.favorites where listing_id = p_listing;
  delete from public.listings where id = p_listing;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'Обявата не беше изтрита.'; end if;

  insert into public.listing_purge_log(actor_id, listing_id, listing_title, shop_id, snapshot)
    values (p_actor, p_listing, plan->'listing'->>'title', (plan->'listing'->>'shop_id')::uuid, plan);
  return jsonb_build_object('deleted', true, 'plan', plan);
end $$;

revoke all on function public.admin_listing_purge_plan(uuid, uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.admin_listing_purge(uuid, uuid, text, uuid[]) from public, anon, authenticated;
grant execute on function public.admin_listing_purge_plan(uuid, uuid, uuid[]) to service_role;
grant execute on function public.admin_listing_purge(uuid, uuid, text, uuid[]) to service_role;

do $$
begin
  if has_function_privilege('authenticated', 'public.admin_listing_purge(uuid,uuid,text,uuid[])', 'EXECUTE')
    or has_function_privilege('anon', 'public.admin_listing_purge(uuid,uuid,text,uuid[])', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.admin_listing_purge(uuid,uuid,text,uuid[])', 'EXECUTE')
    or has_table_privilege('authenticated', 'public.listing_purge_log', 'SELECT') or has_table_privilege('anon', 'public.listing_purge_log', 'SELECT') then
    raise exception 'Post-check failed: purge privileges';
  end if;
end $$;
notify pgrst,'reload schema';
commit;
-- Rollback (nothing is deleted by this file; keep listing_purge_log if any purge ran):
--   drop function public.admin_listing_purge(uuid,uuid,text,uuid[]); drop function public.admin_listing_purge_plan(uuid,uuid,uuid[]);
