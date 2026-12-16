-- Mission 005G: Production SQL 02 of 03 (listing states, plan transition and enforced limits). NOT APPLIED. Run only after the owner's approval.
-- Additive. Applying this file changes NO listing, NO shop and NO plan right:
--   * the transition table is created with started_at = NULL (the 30-day grace period is NOT started; only plan_transition_start() starts it,
--     and only a super_admin can call it);
--   * until it is started and then expires, every shop keeps exactly its present limit (legacy rule: Free = 10);
--   * from then on the limit of a shop is the final one (Free 3, Build 10, Build Pro 25, Business unlimited), but inherited paid rights of
--     a legacy plan are never reduced (the larger of the two applies, NULL = unlimited);
--   * nothing is ever deleted: surplus listings are hidden with hidden_reason='plan_limit' and can be re-activated.
begin;
set local lock_timeout='5s';
set local statement_timeout='5min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    or to_regclass('public.billing_sandbox') is not null then
    raise exception 'Expected the verified Production project';
  end if;
  if to_regclass('public.billing_live_offers') is null
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='listings' and column_name='archived_at') then
    raise exception 'Missing prerequisites (005f-01, 004c-01)';
  end if;
end $$;

-- ===== listing states: the reason a listing is hidden is stored apart from moderation and from the seller's archive
alter table public.listings add column if not exists hidden_reason text check (hidden_reason in ('plan_limit'));
alter table public.listings add column if not exists hidden_at timestamptz;
comment on column public.listings.hidden_reason is 'Why the system (not the seller, not a moderator) hid the listing: plan_limit. Independent of archived_at and moderation_status.';

-- ===== transition configuration (singleton) and the seller's choices
create table if not exists public.plan_transition (
  singleton boolean primary key default true check (singleton),
  grace_days integer not null default 30 check (grace_days between 1 and 365),
  started_at timestamptz,
  started_by uuid
);
insert into public.plan_transition (singleton) values (true) on conflict do nothing;
alter table public.plan_transition enable row level security;
revoke all on public.plan_transition from public, anon, authenticated;
grant select on public.plan_transition to service_role;

-- IMPORTANT: no foreign key to shops here. A table with foreign keys to BOTH listings and shops makes PostgREST see a many-to-many path
-- listings<->shops and every embed such as `shop:shops!inner(...)` fails with PGRST201 (ambiguous relationship). plan_transition_choose()
-- checks that each listing belongs to the shop, and the listing foreign key (on delete cascade) cleans the rows.
create table if not exists public.plan_transition_choices (
  shop_id uuid not null,
  listing_id uuid not null references public.listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (shop_id, listing_id)
);
alter table public.plan_transition_choices enable row level security;
revoke all on public.plan_transition_choices from public, anon, authenticated;
grant select, insert, delete on public.plan_transition_choices to service_role;

create table if not exists public.plan_notifications (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  shop_id uuid not null references public.shops(id),
  user_id uuid not null,
  kind text not null check (kind in ('grace_started','grace_15d','grace_7d','grace_24h','limit_applied','listings_hidden','upgrade_ok','subscription_expiring','payment_failed')),
  dedupe_key text not null unique,
  payload jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  email_state text not null default 'pending' check (email_state in ('pending','sending','sent','failed','skipped')),
  email_attempts integer not null default 0,
  email_next_attempt_at timestamptz not null default now(),
  email_lease uuid,
  email_sent_at timestamptz,
  email_error text
);
create index if not exists plan_notifications_user on public.plan_notifications (user_id, created_at desc);
create index if not exists plan_notifications_due on public.plan_notifications (email_next_attempt_at) where email_state in ('pending','failed');
alter table public.plan_notifications enable row level security;
revoke all on public.plan_notifications from public, anon, authenticated;
grant select, insert, update on public.plan_notifications to service_role;

-- ===== phase and limits
create or replace function public.plan_transition_phase() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case when t.started_at is null then 'not_started'
              when now() < t.started_at + make_interval(days => t.grace_days) then 'grace'
              else 'enforced' end
  from public.plan_transition t where t.singleton
$$;

-- Final limit of a shop (NULL = unlimited): a live paid plan gives its offer limit; otherwise the Free offer limit;
-- inherited paid rights of a legacy plan are never reduced (the larger applies, NULL = unlimited).
create or replace function public.shop_future_cap(p_shop uuid) returns table(cap_value integer, shop_exists boolean)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s record; legacy_id text; legacy_cap integer; free_cap integer; offer_cap integer; paid boolean; base integer; legacy_paid boolean;
begin
  select * into s from public.shops where id = p_shop;
  if not found then return query select null::integer, false; return; end if;
  select max_listings into free_cap from public.billing_live_offers where id = 'free';
  legacy_id := case when s.plan_expires_at <= now() or s.plan_starts_at > now() then 'free' else s.plan_id end;
  select max_listings into legacy_cap from public.plans where id = legacy_id;
  legacy_paid := legacy_id is distinct from 'free';
  base := case when legacy_paid then legacy_cap else free_cap end;
  paid := s.billing_live_plan_until > now() and s.stripe_live_subscription_id is not null and s.billing_live_plan_id is not null;
  if paid then
    select max_listings into offer_cap from public.billing_live_offers where id = s.billing_live_plan_id;
    base := case when base is null or offer_cap is null then null else greatest(base, offer_cap) end;
  end if;
  return query select base, true;
end $$;

create or replace function public.shop_current_cap(p_shop uuid) returns table(cap_value integer, shop_exists boolean)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare phase text := public.plan_transition_phase(); legacy integer; ok boolean;
begin
  if phase = 'enforced' then return query select * from public.shop_future_cap(p_shop); return; end if;
  select exists(select 1 from public.shops where id = p_shop) into ok;
  if not ok then return query select null::integer, false; return; end if;
  -- before the grace period ends the present rules apply unchanged (this is what live_listing_cap already implements)
  select l.max_listings into legacy from (
    select case when p.max_listings is null then null
      when s.billing_live_plan_until > now() and s.stripe_live_subscription_id is not null
        then case when o.max_listings is null then null else greatest(p.max_listings, o.max_listings) end
      else p.max_listings end as max_listings
    from public.shops s join public.plans p on p.id = case when s.plan_expires_at <= now() or s.plan_starts_at > now() then 'free' else s.plan_id end
    left join public.billing_live_offers o on o.id = s.billing_live_plan_id
    where s.id = p_shop) l;
  return query select legacy, true;
end $$;

-- The limit trigger now covers EVERY shop (before: only shops with a live pilot plan). Same shape as before: the shop row is locked, so two
-- concurrent activations cannot both pass.
create or replace function public.enforce_live_listing_limit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare cap integer; known boolean;
begin
  if new.is_request_order or not new.is_active then return new; end if;
  if tg_op = 'UPDATE' and old.is_active and not old.is_request_order and old.shop_id = new.shop_id then return new; end if;
  perform 1 from public.shops where id = new.shop_id for update;
  select c.cap_value, c.shop_exists into cap, known from public.shop_current_cap(new.shop_id) c;
  if not coalesce(known, false) then return new; end if;
  if cap is not null and (select count(*) from public.listings where shop_id = new.shop_id and is_active and not is_request_order and id <> new.id) >= cap then
    raise exception 'Достигнат е лимитът за активни обяви.';
  end if;
  return new;
end $$;
revoke all on function public.enforce_live_listing_limit() from public, anon, authenticated;
drop trigger if exists enforce_live_listing_limit on public.listings;
create trigger enforce_live_listing_limit before insert or update of is_active, is_request_order, shop_id
  on public.listings for each row execute function public.enforce_live_listing_limit();

-- ===== notifications
create or replace function public.plan_notify(p_shop uuid, p_kind text, p_key text, p_payload jsonb default '{}'::jsonb) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare owner uuid; n integer;
begin
  select owner_id into owner from public.shops where id = p_shop;
  if owner is null then return false; end if;
  insert into public.plan_notifications (shop_id, user_id, kind, dedupe_key, payload) values (p_shop, owner, p_kind, p_key, p_payload) on conflict (dedupe_key) do nothing;
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- ===== preview, choices, apply, reactivate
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

create or replace function public.plan_transition_choose(p_shop uuid, p_listings uuid[]) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare fut integer; n integer;
begin
  perform 1 from public.shops where id = p_shop for update;
  select cap_value into fut from public.shop_future_cap(p_shop);
  n := coalesce(cardinality(p_listings), 0);
  if (select count(distinct x) from unnest(coalesce(p_listings, '{}')) x) <> n then raise exception 'Duplicate listing in selection'; end if;
  if fut is not null and n > fut then raise exception 'Избрани са повече обяви от бъдещия лимит.'; end if;
  if exists (select 1 from unnest(coalesce(p_listings, '{}')) x where not exists (
      select 1 from public.listings l where l.id = x and l.shop_id = p_shop and not l.is_request_order and l.archived_at is null
        and l.moderation_status is distinct from 'flagged' and (l.is_active or l.hidden_reason = 'plan_limit'))) then
    raise exception 'Невалидна обява в избора.';
  end if;
  delete from public.plan_transition_choices where shop_id = p_shop;
  insert into public.plan_transition_choices (shop_id, listing_id) select p_shop, x from unnest(coalesce(p_listings, '{}')) x;
  return n;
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

create or replace function public.plan_transition_apply_all() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare s record; shops_n integer := 0; hidden_n integer := 0; h integer;
begin
  if public.plan_transition_phase() <> 'enforced' then return jsonb_build_object('phase', public.plan_transition_phase(), 'shops', 0, 'hidden', 0); end if;
  for s in select id from public.shops order by id loop
    h := public.plan_transition_apply(s.id); shops_n := shops_n + 1; hidden_n := hidden_n + h;
  end loop;
  return jsonb_build_object('phase', 'enforced', 'shops', shops_n, 'hidden', hidden_n);
end $$;

-- Re-activates listings hidden because of the plan limit, up to the free capacity. Never touches listings archived by the seller or
-- returned by a moderator.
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

-- ===== start of the grace period: super_admin only, once. NOTHING in this file calls it.
create or replace function public.plan_transition_start(p_actor uuid, p_days integer default 30) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare t record; s record; ends timestamptz; n integer := 0;
begin
  if not exists(select 1 from public.profiles where id = p_actor and role = 'super_admin' and coalesce(is_deactivated, false) = false) then
    raise exception 'Only an active super_admin can start the transition' using errcode = '42501';
  end if;
  select * into t from public.plan_transition where singleton for update;
  if t.started_at is not null then raise exception 'Transition already started' using errcode = 'P0001'; end if;
  update public.plan_transition set started_at = now(), grace_days = p_days, started_by = p_actor where singleton;
  ends := now() + make_interval(days => p_days);
  for s in select id from public.shops loop
    if public.plan_notify(s.id, 'grace_started', 'grace_started:' || s.id || ':' || ends::text, jsonb_build_object('ends_at', ends)) then n := n + 1; end if;
  end loop;
  return jsonb_build_object('started', true, 'ends_at', ends, 'notified', n);
end $$;

-- Scheduled reminders (15 days, 7 days, 24 hours), only for shops that still have listings to lose. Idempotent: one row per key.
create or replace function public.plan_notifications_schedule(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare t record; ends timestamptz; s record; pv jsonb; n integer := 0; left_ interval;
begin
  select * into t from public.plan_transition where singleton;
  if t.started_at is null then return 0; end if;
  ends := t.started_at + make_interval(days => t.grace_days);
  if p_now >= ends then return 0; end if;
  left_ := ends - p_now;
  for s in select id from public.shops loop
    pv := public.plan_transition_preview(s.id);
    if coalesce((pv->>'affected')::integer, 0) = 0 then continue; end if;
    if left_ <= interval '15 days' and public.plan_notify(s.id, 'grace_15d', 'grace_15d:' || s.id || ':' || ends::text, pv) then n := n + 1; end if;
    if left_ <= interval '7 days' and public.plan_notify(s.id, 'grace_7d', 'grace_7d:' || s.id || ':' || ends::text, pv) then n := n + 1; end if;
    if left_ <= interval '24 hours' and public.plan_notify(s.id, 'grace_24h', 'grace_24h:' || s.id || ':' || ends::text, pv) then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- The seller's own view (used by the listing form and the dashboard): authenticated callers only see their own shop.
create or replace function public.my_listing_limits() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare sid uuid;
begin
  select id into sid from public.shops where owner_id = auth.uid() limit 1;
  if sid is null then return jsonb_build_object('found', false); end if;
  return public.plan_transition_preview(sid) - 'affected_ids';
end $$;

-- ===== the hidden-by-limit marker is written only by the plan functions and the service role, never by the seller's own API calls
-- (same pattern as guard_listing_moderation / guard_listing_entitlements). Without it a seller could relabel an archived listing as "hidden by limit"
-- (so a later upgrade would re-activate it) or clear the marker on a hidden one. Activation itself stays limited by the listing-limit trigger.
create or replace function public.guard_listing_hidden_state() returns trigger
language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if tg_op = 'INSERT' then
    if new.hidden_reason is not null or new.hidden_at is not null then raise exception 'Protected listing state' using errcode = '42501'; end if;
  elsif new.hidden_reason is distinct from old.hidden_reason or new.hidden_at is distinct from old.hidden_at then
    raise exception 'Protected listing state' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.guard_listing_hidden_state() from public, anon, authenticated;
drop trigger if exists guard_listing_hidden_state on public.listings;
create trigger guard_listing_hidden_state before insert or update on public.listings for each row execute function public.guard_listing_hidden_state();

do $$
declare f text;
begin
  foreach f in array array['plan_transition_phase()','shop_future_cap(uuid)','shop_current_cap(uuid)','plan_notify(uuid,text,text,jsonb)','plan_transition_preview(uuid)',
    'plan_transition_choose(uuid,uuid[])','plan_transition_apply(uuid)','plan_transition_apply_all()','plan_transition_reactivate(uuid)',
    'plan_transition_start(uuid,integer)','plan_notifications_schedule(timestamptz)','my_listing_limits()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    if f <> 'my_listing_limits()' then execute format('grant execute on function public.%s to service_role', f); end if;
  end loop;
end $$;
grant execute on function public.my_listing_limits() to authenticated, service_role;

do $$
begin
  if (select started_at from public.plan_transition where singleton) is not null then raise exception 'Post-check failed: grace period must NOT be started'; end if;
  if public.plan_transition_phase() <> 'not_started' then raise exception 'Post-check failed: phase'; end if;
  if has_function_privilege('authenticated', 'public.plan_transition_start(uuid,integer)', 'EXECUTE')
    or has_function_privilege('anon', 'public.plan_transition_apply_all()', 'EXECUTE')
    or has_table_privilege('authenticated', 'public.plan_notifications', 'SELECT') then raise exception 'Post-check failed: privileges'; end if;
  if exists (select 1 from public.listings where hidden_reason is not null) then raise exception 'Post-check failed: no listing may be hidden by this file'; end if;
end $$;
notify pgrst,'reload schema';
commit;
-- Rollback: see 005g-rollback.sql (non-destructive).
