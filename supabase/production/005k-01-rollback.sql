-- Rollback of 005k-01: ordering back to newest-first; complaints table moved out of public (data kept); config rows reset.
begin;
create or replace function public.plan_transition_preview(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare t record; cur integer; fut integer; known boolean; active integer; hidden integer; affected jsonb; ends timestamptz;
begin
  select * into t from public.plan_transition where singleton;
  select c.cap_value, c.shop_exists into cur, known from public.shop_current_cap(p_shop) c;
  if not coalesce(known, false) then return jsonb_build_object('found', false); end if;
  select f.cap_value into fut from public.shop_future_cap(p_shop) f;
  select count(*) into active from public.listings where shop_id = p_shop and is_active and not is_request_order;
  select count(*) into hidden from public.listings where shop_id = p_shop and hidden_reason = 'plan_limit' and not is_active;
  -- deterministic order: the seller's choices first, then newest published first, id as the last tie-breaker
  select coalesce(jsonb_agg(x.id order by x.rn), '[]') into affected from (
    select l.id, row_number() over (order by (c.listing_id is null), l.created_at desc, l.id desc) rn
    from public.listings l left join public.plan_transition_choices c on c.shop_id = l.shop_id and c.listing_id = l.id
    where l.shop_id = p_shop and l.is_active and not l.is_request_order) x
    where fut is not null and x.rn > fut;
  ends := case when t.started_at is null then null else t.started_at + make_interval(days => t.grace_days) end;
  return jsonb_build_object('found', true, 'phase', public.plan_transition_phase(), 'grace_days', t.grace_days, 'started_at', t.started_at, 'ends_at', ends,
    'current_cap', cur, 'future_cap', fut, 'active', active, 'hidden_by_limit', hidden, 'affected_ids', affected, 'affected', jsonb_array_length(affected));
end $$;
create or replace function public.plan_transition_apply(p_shop uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare cap integer; known boolean; hidden integer := 0; ends timestamptz;
begin
  if public.plan_transition_phase() <> 'enforced' then return 0; end if;
  perform 1 from public.shops where id = p_shop for update;
  select c.cap_value, c.shop_exists into cap, known from public.shop_current_cap(p_shop) c;
  if not coalesce(known, false) then return 0; end if;
  if cap is not null then
    with ranked as (
      select l.id, row_number() over (order by (c.listing_id is null), l.created_at desc, l.id desc) rn
      from public.listings l left join public.plan_transition_choices c on c.shop_id = l.shop_id and c.listing_id = l.id
      where l.shop_id = p_shop and l.is_active and not l.is_request_order)
    update public.listings l set is_active = false, hidden_reason = 'plan_limit', hidden_at = now()
      from ranked r where l.id = r.id and r.rn > cap;
    get diagnostics hidden = row_count;
  end if;
  select t.started_at + make_interval(days => t.grace_days) into ends from public.plan_transition t where t.singleton;
  perform public.plan_notify(p_shop, 'limit_applied', 'limit_applied:' || p_shop || ':' || ends::text, jsonb_build_object('cap', cap));
  if hidden > 0 then
    perform public.plan_notify(p_shop, 'listings_hidden', 'listings_hidden:' || p_shop || ':' || ends::text, jsonb_build_object('hidden', hidden, 'cap', cap));
  end if;
  return hidden;
end $$;
create or replace function public.plan_transition_reactivate(p_shop uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare cap integer; known boolean; active integer; room integer; n integer := 0;
begin
  perform 1 from public.shops where id = p_shop for update;
  select c.cap_value, c.shop_exists into cap, known from public.shop_current_cap(p_shop) c;
  if not coalesce(known, false) then return 0; end if;
  select count(*) into active from public.listings where shop_id = p_shop and is_active and not is_request_order;
  room := case when cap is null then 1000000 else greatest(cap - active, 0) end;
  if room = 0 then return 0; end if;
  with pick as (
    select l.id from public.listings l left join public.plan_transition_choices c on c.shop_id = l.shop_id and c.listing_id = l.id
    where l.shop_id = p_shop and l.hidden_reason = 'plan_limit' and not l.is_active and l.archived_at is null
      and l.moderation_status is distinct from 'flagged' and not l.is_request_order
    order by (c.listing_id is null), l.created_at desc, l.id desc limit room)
  update public.listings l set is_active = true, hidden_reason = null, hidden_at = null from pick where l.id = pick.id;
  get diagnostics n = row_count;
  return n;
end $$;
create or replace function public.billing_enforce_shop_limit(p_shop uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare cap integer; known boolean; hidden integer := 0;
begin
  perform 1 from public.shops where id = p_shop for update;
  select c.cap_value, c.shop_exists into cap, known from public.shop_current_cap(p_shop) c;
  if not coalesce(known, false) or cap is null then return 0; end if;
  with ranked as (
    select l.id, row_number() over (order by (c.listing_id is null), l.created_at desc, l.id desc) rn
    from public.listings l left join public.plan_transition_choices c on c.shop_id = l.shop_id and c.listing_id = l.id
    where l.shop_id = p_shop and l.is_active and not l.is_request_order)
  update public.listings l set is_active = false, hidden_reason = 'plan_limit', hidden_at = now()
    from ranked r where l.id = r.id and r.rn > cap;
  get diagnostics hidden = row_count;
  if hidden > 0 then
    perform public.plan_notify(p_shop, 'listings_hidden', 'billing_hidden:' || p_shop || ':' || to_char(now(), 'YYYY-MM-DD') || ':' || cap,
      jsonb_build_object('hidden', hidden, 'cap', cap));
  end if;
  return hidden;
end $$;
create schema if not exists rollback_archive_d49;
do $$ begin if to_regclass('public.order_complaints') is not null then alter table public.order_complaints set schema rollback_archive_d49; end if; end $$;
drop function if exists public.order_complaint_submit(uuid, uuid, text, text); drop function if exists public.order_complaint_respond(uuid, uuid, text); drop function if exists public.order_complaints_sweep(timestamptz);
delete from public.legal_rules where key in ('seller_confirmation', 'order_complaints') and enabled = false;
update public.legal_rules set config = config || '{"min_notice_days": 15}'::jsonb where key = 'terms_notice';
commit;
