-- Mission 005J (advertising): paid promotion of listings, shops and banners. EXPAND ONLY. Starting tariffs (owner-approved, UNPUBLISHED) are seeded; sales are OFF.
-- Builds on 005e-07 (ad_campaigns, ad_daily_stats, ad-images bucket) and the Stripe checkout table billing_checkouts (kind 'ad_campaign', paid through the existing webhook).
--  * placements are rows (capacity, enabled, price per day in EUR cents). The owner-approved starting tariffs are stored but UNPUBLISHED (price_published = false) and sales_enabled = false: nothing can be bought until a super administrator publishes them and switches sales on in the admin panel;
--  * a seller can only create/submit/cancel his own campaign through the service-role API; a campaign owned by a seller can NEVER be live without a verified payment (CHECK ad_campaigns_owner_paid);
--  * moderation (pending_review -> approved/rejected), capacity held per date range, automatic start/expiry by the date window (RLS) + bookkeeping tick;
--  * statistics: one impression and one click per visitor/day (hashed visitor, purged after 3 days), a click needs an impression; clicks never exceed impressions.
-- No credit system. Rollback: 005l-01-rollback.sql.
begin;
do $$
begin
  if current_setting('printingbg.supabase_project_ref', true) = 'gyzjiwuaczfjrkztwjzm'
     and coalesce(current_setting('printingbg.allow_production', true), '') <> 'yes' then
    raise exception 'Not approved for Production';
  end if;
  if to_regclass('public.ad_campaigns') is null or to_regclass('public.billing_checkouts') is null
     or to_regprocedure('public.apply_billing_event(text,text,text,bigint,uuid,jsonb)') is null then
    raise exception 'Missing prerequisites (005e-07, billing)';
  end if;
end $$;

-- ===== placements and settings
create table if not exists public.ad_placements (
  key text primary key check (key ~ '^[a-z_]{3,40}$'),
  kind text not null check (kind in ('banner', 'listing', 'shop')),
  label text not null check (char_length(label) between 3 and 80),
  description text not null default '' check (char_length(description) <= 300),
  capacity integer not null default 1 check (capacity between 1 and 50),
  enabled boolean not null default true,
  price_per_day_cents integer check (price_per_day_cents is null or price_per_day_cents between 1 and 1000000),
  price_published boolean not null default false,
  min_days integer not null default 3 check (min_days between 1 and 90),
  max_days integer not null default 30 check (max_days between 1 and 365),
  sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  check (max_days >= min_days),
  check (not price_published or price_per_day_cents is not null)
);
insert into public.ad_placements (key, kind, label, description, capacity, sort_order, price_per_day_cents, min_days, max_days) values
  ('home_listings', 'listing', 'Начална страница — промотирани обяви', 'Обявата се показва в началния блок „Подбрано от каталога“, с белег „Реклама“.', 4, 10, 49, 7, 30),
  ('catalog_listings', 'listing', 'Каталог — промотирани обяви', 'Обявата се показва най-отгоре в каталога с изделия, с белег „Реклама“.', 4, 20, 29, 7, 30),
  ('home_shops', 'shop', 'Начална страница — промотирани магазини', 'Магазинът се показва в блока с производители, с белег „Реклама“.', 3, 30, 69, 7, 30),
  ('stores_shops', 'shop', 'Списък с магазини — промотирани магазини', 'Магазинът се показва най-отгоре в списъка с магазини, с белег „Реклама“.', 4, 40, 39, 7, 30),
  ('catalog_banner', 'banner', 'Каталог — банер', 'Широк банер над каталога с изделия (1200×300 px).', 1, 50, 99, 7, 30),
  ('home_left', 'banner', 'Начална страница — банер вляво', 'Страничен банер 300×600 px (само на широки екрани).', 1, 60, 149, 7, 30),
  ('home_right', 'banner', 'Начална страница — банер вдясно', 'Страничен банер 300×600 px (само на широки екрани).', 1, 70, 149, 7, 30)
on conflict (key) do nothing;

create table if not exists public.ad_settings (
  singleton boolean primary key default true check (singleton),
  sales_enabled boolean not null default false,
  max_ahead_days integer not null default 60 check (max_ahead_days between 1 and 365),
  max_open_per_owner integer not null default 10 check (max_open_per_owner between 1 and 100),
  updated_at timestamptz not null default now()
);
insert into public.ad_settings (singleton) values (true) on conflict do nothing;

-- ===== campaigns: more kinds, owners, price snapshot, payment
alter table public.ad_campaigns add column if not exists kind text not null default 'banner';
alter table public.ad_campaigns add column if not exists listing_id uuid references public.listings(id) on delete set null;
alter table public.ad_campaigns add column if not exists owner_id uuid references auth.users(id) on delete set null;
alter table public.ad_campaigns add column if not exists days integer;
alter table public.ad_campaigns add column if not exists price_per_day_cents integer;
alter table public.ad_campaigns add column if not exists amount_cents integer;
alter table public.ad_campaigns add column if not exists checkout_id uuid references public.billing_checkouts(id);
alter table public.ad_campaigns add column if not exists paid_at timestamptz;
alter table public.ad_campaigns add column if not exists refund_needed boolean not null default false;
alter table public.ad_campaigns add column if not exists hold_until timestamptz;
alter table public.ad_campaigns add column if not exists submitted_at timestamptz;
alter table public.ad_campaigns add column if not exists reviewed_by uuid references auth.users(id) on delete set null;
alter table public.ad_campaigns add column if not exists reviewed_at timestamptz;
alter table public.ad_campaigns add column if not exists review_note text check (review_note is null or char_length(review_note) <= 500);
alter table public.ad_campaigns alter column image_url drop not null;
alter table public.ad_campaigns alter column target_url drop not null;
alter table public.ad_campaigns alter column advertiser drop not null;
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'public.ad_campaigns'::regclass and contype = 'c'
            and (pg_get_constraintdef(oid) ilike '%home_left%' or pg_get_constraintdef(oid) ilike '%draft%') loop
    execute format('alter table public.ad_campaigns drop constraint %I', c.conname);
  end loop;
  alter table public.ad_campaigns add constraint ad_campaigns_status_check check (status in
    ('draft', 'pending_review', 'rejected', 'approved', 'scheduled', 'active', 'paused', 'ended', 'canceled'));
  if not exists (select 1 from pg_constraint where conname = 'ad_campaigns_slot_fk') then
    alter table public.ad_campaigns add constraint ad_campaigns_slot_fk foreign key (slot) references public.ad_placements(key);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ad_campaigns_kind_check') then
    alter table public.ad_campaigns add constraint ad_campaigns_kind_check check (kind in ('banner', 'listing', 'shop'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ad_campaigns_kind_fields') then
    alter table public.ad_campaigns add constraint ad_campaigns_kind_fields check (
      (kind <> 'banner' or (image_url is not null and target_url is not null))
      and (kind <> 'listing' or listing_id is not null) and (kind <> 'shop' or shop_id is not null));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ad_campaigns_owner_paid') then
    -- No free activation: a campaign owned by a seller is scheduled/active/paused only with a recorded payment of the exact price snapshot.
    alter table public.ad_campaigns add constraint ad_campaigns_owner_paid check (
      owner_id is null or status not in ('scheduled', 'active', 'paused') or (paid_at is not null and checkout_id is not null and amount_cents is not null and amount_cents > 0));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ad_campaigns_amount_check') then
    alter table public.ad_campaigns add constraint ad_campaigns_amount_check check (
      owner_id is null or days is null or (amount_cents = days * price_per_day_cents));
  end if;
end $$;
create index if not exists ad_campaigns_owner_idx on public.ad_campaigns (owner_id, created_at desc) where owner_id is not null;
create index if not exists ad_campaigns_slot_range_idx on public.ad_campaigns (slot, starts_at, ends_at) where status in ('approved', 'scheduled', 'active', 'paused');
create unique index if not exists ad_campaigns_checkout_idx on public.ad_campaigns (checkout_id) where checkout_id is not null;

create table if not exists public.ad_campaign_events (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  at timestamptz not null default now(),
  actor uuid,
  action text not null,
  note text check (note is null or char_length(note) <= 500)
);
create index if not exists ad_campaign_events_campaign on public.ad_campaign_events (campaign_id, at);

create table if not exists public.ad_event_dedupe (
  campaign_id uuid not null,
  day date not null,
  visitor text not null check (char_length(visitor) = 32),
  kind text not null check (kind in ('impression', 'click')),
  primary key (campaign_id, day, visitor, kind)
);

-- RLS: tables are private; only the service role (API routes) reads or writes them. The public sees only live campaigns and only the display columns.
alter table public.ad_placements enable row level security;
alter table public.ad_settings enable row level security;
alter table public.ad_campaign_events enable row level security;
alter table public.ad_event_dedupe enable row level security;
revoke all on public.ad_placements, public.ad_settings, public.ad_campaign_events, public.ad_event_dedupe from public, anon, authenticated;
grant select, insert, update on public.ad_placements, public.ad_settings to service_role;
grant select, insert on public.ad_campaign_events to service_role;
grant select, insert, delete on public.ad_event_dedupe to service_role;
grant select, insert, update on public.ad_campaigns to service_role;

-- A scheduled paid campaign goes live by itself when its window opens (and disappears when it closes): no worker is needed for the display.
drop policy if exists "Live ad campaigns are public" on public.ad_campaigns;
create policy "Live ad campaigns are public" on public.ad_campaigns for select to anon, authenticated
  using (status in ('active', 'scheduled') and now() >= starts_at and now() < ends_at);
revoke select on public.ad_campaigns from anon, authenticated;
grant select (id, title, advertiser, shop_id, slot, kind, listing_id, image_url, image_alt, target_url, status, starts_at, ends_at) on public.ad_campaigns to anon, authenticated;

-- ===== capacity: maximum number of concurrent campaigns in a placement during a date range (own campaign excluded)
create or replace function public.ad_max_concurrent(p_slot text, p_start timestamptz, p_end timestamptz, p_exclude uuid default null, p_now timestamptz default now())
returns integer language sql stable security definer set search_path = public as $$
  with c as (
    select starts_at, ends_at from public.ad_campaigns
     where slot = p_slot and (p_exclude is null or id <> p_exclude) and starts_at < p_end and ends_at > p_start
       and (status in ('scheduled', 'active', 'paused') or (status = 'approved' and hold_until > p_now))
  ), pts as (select p_start as t union select starts_at from c where starts_at > p_start)
  select coalesce(max((select count(*) from c where c.starts_at <= pts.t and c.ends_at > pts.t)), 0)::integer from pts
$$;

create or replace function public.ad_availability(p_slot text, p_start timestamptz, p_days integer, p_now timestamptz default now())
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p public.ad_placements; used integer;
begin
  select * into p from public.ad_placements where key = p_slot;
  if not found then return jsonb_build_object('ok', false, 'reason', 'unknown_placement'); end if;
  used := public.ad_max_concurrent(p_slot, p_start, p_start + make_interval(days => p_days), null, p_now);
  return jsonb_build_object('ok', p.enabled and used < p.capacity, 'capacity', p.capacity, 'used', used, 'free', greatest(p.capacity - used, 0), 'enabled', p.enabled);
end $$;

create or replace function public.ad_log(p_id uuid, p_actor uuid, p_action text, p_note text default null) returns void
language sql security definer set search_path = public as $$ insert into public.ad_campaign_events (campaign_id, actor, action, note) values (p_id, p_actor, p_action, left(p_note, 500)) $$;

-- ===== seller: create a draft (price snapshot from the published placement price; nothing is charged here)
create or replace function public.ad_campaign_create(p_owner uuid, p_shop uuid, p_kind text, p_slot text, p_listing uuid, p_title text, p_image_url text, p_image_alt text, p_target_url text, p_start timestamptz, p_days integer, p_now timestamptz default now())
returns uuid language plpgsql security definer set search_path = public as $$
declare s public.ad_settings; p public.ad_placements; shop_name text; v_id uuid; open_n integer; sday timestamptz := date_trunc('day', p_start at time zone 'utc') at time zone 'utc';
begin
  select * into s from public.ad_settings where singleton;
  if not s.sales_enabled then raise exception 'sales_disabled'; end if;
  select * into p from public.ad_placements where key = p_slot for share;
  if not found or p.kind <> p_kind or not p.enabled then raise exception 'invalid_placement'; end if;
  if not p.price_published or p.price_per_day_cents is null then raise exception 'prices_not_published'; end if;
  if p_days is null or p_days < p.min_days or p_days > p.max_days then raise exception 'invalid_duration'; end if;
  if sday < date_trunc('day', p_now at time zone 'utc') at time zone 'utc' + interval '1 day' or sday > p_now + make_interval(days => s.max_ahead_days) then raise exception 'invalid_start'; end if;
  select name into shop_name from public.shops where id = p_shop and owner_id = p_owner and is_active;
  if not found then raise exception 'not_owner'; end if;
  if p_kind = 'listing' and not exists (select 1 from public.listings where id = p_listing and shop_id = p_shop and is_active and not coalesce(is_request_order, false)) then raise exception 'invalid_listing'; end if;
  select count(*) into open_n from public.ad_campaigns where owner_id = p_owner and status in ('draft', 'pending_review', 'approved');
  if open_n >= s.max_open_per_owner then raise exception 'too_many_open'; end if;
  insert into public.ad_campaigns (kind, owner_id, shop_id, listing_id, slot, title, advertiser, image_url, image_alt, target_url, status, starts_at, ends_at, days, price_per_day_cents, amount_cents, created_by)
  values (p_kind, p_owner, p_shop, case when p_kind = 'listing' then p_listing end, p_slot, left(p_title, 80), shop_name, case when p_kind = 'banner' then p_image_url end, coalesce(left(p_image_alt, 140), ''),
          case when p_kind = 'banner' then p_target_url end, 'draft', sday, sday + make_interval(days => p_days), p_days, p.price_per_day_cents, p_days * p.price_per_day_cents, p_owner)
  returning ad_campaigns.id into v_id;
  perform public.ad_log(v_id, p_owner, 'created');
  return v_id;
end $$;

create or replace function public.ad_campaign_submit(p_id uuid, p_owner uuid, p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = public as $$
declare c public.ad_campaigns; a jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('ad:' || (select slot from public.ad_campaigns where id = p_id), 0));
  select * into c from public.ad_campaigns where id = p_id and owner_id = p_owner for update;
  if not found then raise exception 'not_found'; end if;
  if c.status not in ('draft', 'rejected') then raise exception 'invalid_state'; end if;
  if c.starts_at < p_now + interval '1 hour' then raise exception 'invalid_start'; end if;
  a := public.ad_availability(c.slot, c.starts_at, c.days, p_now);
  if not (a->>'ok')::boolean then raise exception 'no_capacity'; end if;
  update public.ad_campaigns set status = 'pending_review', submitted_at = p_now, review_note = null, updated_at = p_now where id = p_id;
  perform public.ad_log(p_id, p_owner, 'submitted');
end $$;

create or replace function public.ad_campaign_cancel(p_id uuid, p_owner uuid, p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.ad_campaigns set status = 'canceled', hold_until = null, updated_at = p_now where id = p_id and owner_id = p_owner and status in ('draft', 'pending_review', 'approved', 'rejected');
  if not found then raise exception 'invalid_state'; end if;
  perform public.ad_log(p_id, p_owner, 'canceled');
end $$;

-- ===== admin: approve (capacity is held for 48 h so the seller can pay) or reject (reason required)
create or replace function public.ad_campaign_review(p_id uuid, p_admin uuid, p_decision text, p_note text, p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = public as $$
declare c public.ad_campaigns; a jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('ad:' || (select slot from public.ad_campaigns where id = p_id), 0));
  select * into c from public.ad_campaigns where id = p_id for update;
  if not found or c.owner_id is null then raise exception 'not_found'; end if;
  if c.status <> 'pending_review' then raise exception 'invalid_state'; end if;
  if p_decision = 'reject' then
    if p_note is null or char_length(trim(p_note)) < 3 then raise exception 'note_required'; end if;
    update public.ad_campaigns set status = 'rejected', reviewed_by = p_admin, reviewed_at = p_now, review_note = left(trim(p_note), 500), updated_at = p_now where id = p_id;
    perform public.ad_log(p_id, p_admin, 'rejected', p_note); return;
  end if;
  if p_decision <> 'approve' then raise exception 'invalid_decision'; end if;
  if c.starts_at < p_now + interval '2 hours' then raise exception 'invalid_start'; end if;
  a := public.ad_availability(c.slot, c.starts_at, c.days, p_now);
  if not (a->>'ok')::boolean then raise exception 'no_capacity'; end if;
  update public.ad_campaigns set status = 'approved', hold_until = p_now + interval '48 hours', reviewed_by = p_admin, reviewed_at = p_now, review_note = nullif(left(trim(coalesce(p_note, '')), 500), ''), updated_at = p_now where id = p_id;
  perform public.ad_log(p_id, p_admin, 'approved', p_note);
end $$;

-- ===== payment: prepare (re-checks capacity, extends the hold past the Stripe session) and mark paid (called from apply_billing_event)
create or replace function public.ad_campaign_checkout_prepare(p_id uuid, p_owner uuid, p_now timestamptz default now())
returns table(amount_cents integer, title text, shop_id uuid, kind text, days integer, starts_at timestamptz, checkout_id uuid)
language plpgsql security definer set search_path = public as $$
declare c public.ad_campaigns; n integer; s public.ad_settings;
begin
  select * into s from public.ad_settings where singleton;
  if not s.sales_enabled then raise exception 'sales_disabled'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ad:' || (select slot from public.ad_campaigns where id = p_id), 0));
  select * into c from public.ad_campaigns where id = p_id and owner_id = p_owner for update;
  if not found then raise exception 'not_found'; end if;
  if c.status <> 'approved' then raise exception 'invalid_state'; end if;
  if c.starts_at < p_now + interval '1 hour' then raise exception 'invalid_start'; end if;
  n := public.ad_max_concurrent(c.slot, c.starts_at, c.ends_at, c.id, p_now);
  if n >= (select capacity from public.ad_placements where key = c.slot) then raise exception 'no_capacity'; end if;
  update public.ad_campaigns set hold_until = greatest(coalesce(hold_until, p_now), p_now + interval '45 minutes'), updated_at = p_now where id = p_id;
  return query select c.amount_cents, c.title, c.shop_id, c.kind, c.days, c.starts_at, c.checkout_id;
end $$;

-- ===== financial documents: a paid campaign becomes ONE draft invoice line in the existing register (idempotent per campaign: source_ref 'ad:<id>').
-- It is only a draft: no number, no tax regime, no VAT. It is issued by the existing invoicing run (runInvoicing) ONLY when the owner has confirmed the issuer and enabled a tax regime.
create or replace function public.billing_ad_draft(p_campaign uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare c public.ad_campaigns; d uuid;
begin
  select * into c from public.ad_campaigns where id = p_campaign and owner_id is not null and paid_at is not null and status in ('scheduled', 'active', 'paused', 'ended') and amount_cents > 0;
  if not found then return null; end if;
  select id into d from public.billing_documents where source_ref = 'ad:' || c.id::text;
  if d is not null then return d; end if;
  insert into public.billing_documents(doc_type, shop_id, period_start, period_end, source_ref)
    values ('invoice', c.shop_id, (c.starts_at at time zone 'utc')::date, greatest((c.starts_at at time zone 'utc')::date, ((c.ends_at - interval '1 second') at time zone 'utc')::date), 'ad:' || c.id::text)
    on conflict (source_ref) do nothing returning id into d;
  if d is null then select id into d from public.billing_documents where source_ref = 'ad:' || c.id::text; return d; end if;
  insert into public.billing_document_lines values (d, 1, null, null, left('Реклама в 3DPrintingBG: ' || c.title || ' (' || c.days || ' дни)', 200), c.amount_cents) on conflict do nothing;
  return d;
end $$;

create or replace function public.ad_campaign_mark_paid(p_checkout uuid, p_intent text, p_charge text, p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = public as $$
declare c public.ad_campaigns; b public.billing_checkouts;
begin
  select * into b from public.billing_checkouts where id = p_checkout;
  select * into c from public.ad_campaigns where id = (b.payload->>'campaign_id')::uuid and owner_id = b.user_id for update;
  if not found then raise exception 'Ad campaign not found for checkout'; end if;
  if c.amount_cents is distinct from b.amount or b.kind <> 'ad_campaign' or (c.checkout_id is not null and c.checkout_id <> b.id and c.status <> 'approved') then raise exception 'Ad payment mismatch'; end if;
  if c.status = 'approved' then
    -- a start that has already passed begins now and keeps the paid duration
    update public.ad_campaigns set status = 'scheduled', paid_at = p_now, checkout_id = p_checkout, hold_until = null,
      starts_at = greatest(starts_at, date_trunc('minute', p_now)), ends_at = greatest(starts_at, date_trunc('minute', p_now)) + make_interval(days => days), updated_at = p_now where id = c.id;
    perform public.ad_log(c.id, null, 'paid');
    perform public.billing_ad_draft(c.id);
  else
    -- money arrived for a campaign that is no longer payable (e.g. canceled meanwhile): keep the payment, never run the ad, flag for a manual refund
    update public.ad_campaigns set paid_at = coalesce(paid_at, p_now), checkout_id = coalesce(checkout_id, p_checkout), refund_needed = true, updated_at = p_now where id = c.id;
    perform public.ad_log(c.id, null, 'paid_unusable', c.status);
  end if;
end $$;

-- ===== admin: pause / resume / end (stats and history stay)
create or replace function public.ad_campaign_admin_action(p_id uuid, p_admin uuid, p_action text, p_note text default null, p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = public as $$
declare c public.ad_campaigns;
begin
  select * into c from public.ad_campaigns where id = p_id for update;
  if not found or c.owner_id is null then raise exception 'not_found'; end if;
  if p_action = 'pause' and c.status in ('scheduled', 'active') then update public.ad_campaigns set status = 'paused', updated_at = p_now where id = p_id;
  elsif p_action = 'resume' and c.status = 'paused' and c.paid_at is not null then update public.ad_campaigns set status = case when starts_at > p_now then 'scheduled' else 'active' end, updated_at = p_now where id = p_id;
  elsif p_action = 'end' and c.status in ('scheduled', 'active', 'paused') then update public.ad_campaigns set status = 'ended', ends_at = least(ends_at, p_now), updated_at = p_now where id = p_id;
  elsif p_action = 'refund_done' and c.refund_needed then update public.ad_campaigns set refund_needed = false, updated_at = p_now where id = p_id;
  else raise exception 'invalid_state'; end if;
  perform public.ad_log(p_id, p_admin, p_action, p_note);
end $$;

-- ===== bookkeeping (the display does not depend on it): scheduled -> active, expiry, lapsed approvals, dedupe purge
create or replace function public.ad_tick(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a integer; e integer; l integer; d integer;
begin
  update public.ad_campaigns set status = 'active', updated_at = p_now where status = 'scheduled' and starts_at <= p_now and ends_at > p_now; get diagnostics a = row_count;
  update public.ad_campaigns set status = 'ended', updated_at = p_now where status in ('scheduled', 'active', 'paused') and ends_at <= p_now and owner_id is not null; get diagnostics e = row_count;
  update public.ad_campaigns set status = 'canceled', hold_until = null, updated_at = p_now where status in ('draft', 'pending_review', 'approved', 'rejected') and starts_at < p_now + interval '1 hour' and owner_id is not null; get diagnostics l = row_count;
  delete from public.ad_event_dedupe where day < (p_now at time zone 'utc')::date - 2; get diagnostics d = row_count;
  return jsonb_build_object('activated', a, 'ended', e, 'lapsed', l, 'dedupe_purged', d);
end $$;

-- ===== statistics: one impression and one click per hashed visitor and day; a click needs the visitor's impression; clicks never exceed impressions
create or replace function public.record_ad_event_v2(p_campaign uuid, p_kind text, p_visitor text, p_now timestamptz default now()) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_day date := (p_now at time zone 'utc')::date;
begin
  if p_kind not in ('impression', 'click') or p_visitor is null or char_length(p_visitor) <> 32 then return false; end if;
  if not exists (select 1 from public.ad_campaigns c where c.id = p_campaign and c.status in ('active', 'scheduled') and p_now >= c.starts_at and p_now < c.ends_at) then return false; end if;
  if p_kind = 'click' and not exists (select 1 from public.ad_event_dedupe where campaign_id = p_campaign and day = v_day and visitor = p_visitor and kind = 'impression') then return false; end if;
  insert into public.ad_event_dedupe (campaign_id, day, visitor, kind) values (p_campaign, v_day, p_visitor, p_kind) on conflict do nothing;
  if not found then return false; end if;
  insert into public.ad_daily_stats as s (campaign_id, day, impressions, clicks) values (p_campaign, v_day, case when p_kind = 'impression' then 1 else 0 end, 0)
  on conflict (campaign_id, day) do update set impressions = s.impressions + case when p_kind = 'impression' then 1 else 0 end,
    clicks = case when p_kind = 'click' and s.clicks < s.impressions then s.clicks + 1 else s.clicks end;
  return true;
end $$;

-- ===== Stripe: kind 'ad_campaign' (platform charge, no connected account, no fee) handled inside the existing, already hardened apply_billing_event
do $$
declare c record; def text;
begin
  for c in select conname from pg_constraint where conrelid = 'public.billing_checkouts'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%credits_topup%' loop
    execute format('alter table public.billing_checkouts drop constraint %I', c.conname);
  end loop;
  alter table public.billing_checkouts add constraint billing_checkouts_kind_check check (kind in ('order_payment', 'subscription', 'credits_topup', 'ad_campaign'));
  def := pg_get_functiondef('public.apply_billing_event(text,text,text,bigint,uuid,jsonb)'::regprocedure);
  if position('ad_campaign' in def) = 0 then
    if (length(def) - length(replace(def, 'if b.kind=''credits_topup'' then', ''))) / length('if b.kind=''credits_topup'' then') <> 1 then raise exception 'apply_billing_event: marker not found exactly once'; end if;
    def := replace(def, 'if b.kind=''credits_topup'' then', 'if b.kind=''ad_campaign'' then perform public.ad_campaign_mark_paid(b.id, p_data->>''intent'', p_data->>''charge''); elsif b.kind=''credits_topup'' then');
    execute def;
  end if;
  for c in select conname from pg_constraint where conrelid = 'public.billing_cron_runs'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%task%' loop
    execute format('alter table public.billing_cron_runs drop constraint %I', c.conname);
  end loop;
  alter table public.billing_cron_runs add constraint billing_cron_runs_task_check check (task in
    ('reconcile', 'recover', 'limits', 'notify', 'paid-email', 'health', 'webhook', 'legal-mail', 'order-complaints', 'seller-verification', 'email-queue', 'ads'));
end $$;

revoke all on function public.ad_max_concurrent(text, timestamptz, timestamptz, uuid, timestamptz), public.ad_availability(text, timestamptz, integer, timestamptz),
  public.ad_log(uuid, uuid, text, text), public.ad_campaign_create(uuid, uuid, text, text, uuid, text, text, text, text, timestamptz, integer, timestamptz),
  public.ad_campaign_submit(uuid, uuid, timestamptz), public.ad_campaign_cancel(uuid, uuid, timestamptz), public.ad_campaign_review(uuid, uuid, text, text, timestamptz),
  public.ad_campaign_checkout_prepare(uuid, uuid, timestamptz), public.ad_campaign_mark_paid(uuid, text, text, timestamptz),
  public.ad_campaign_admin_action(uuid, uuid, text, text, timestamptz), public.ad_tick(timestamptz), public.record_ad_event_v2(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.ad_max_concurrent(text, timestamptz, timestamptz, uuid, timestamptz), public.ad_availability(text, timestamptz, integer, timestamptz),
  public.ad_log(uuid, uuid, text, text), public.ad_campaign_create(uuid, uuid, text, text, uuid, text, text, text, text, timestamptz, integer, timestamptz),
  public.ad_campaign_submit(uuid, uuid, timestamptz), public.ad_campaign_cancel(uuid, uuid, timestamptz), public.ad_campaign_review(uuid, uuid, text, text, timestamptz),
  public.ad_campaign_checkout_prepare(uuid, uuid, timestamptz), public.ad_campaign_mark_paid(uuid, text, text, timestamptz),
  public.ad_campaign_admin_action(uuid, uuid, text, text, timestamptz), public.ad_tick(timestamptz), public.record_ad_event_v2(uuid, text, text, timestamptz) to service_role;

-- The register's subscription guard ("a Stripe subscription charge is invoiced by Stripe") must not block ad documents: it now applies only to Stripe invoice references (in_...).
do $$
declare def text;
begin
  def := pg_get_functiondef('public.billing_issue_document(uuid,text,jsonb)'::regprocedure);
  if position('if d.source_ref ~ ''^in_'' and coalesce(' in def) > 0 then return; end if;
  if position('if d.source_ref is not null and coalesce(' in def) = 0 then raise exception 'billing_issue_document has an unexpected definition'; end if;
  execute replace(def, 'if d.source_ref is not null and coalesce(', 'if d.source_ref ~ ''^in_'' and coalesce(');
end $$;
revoke all on function public.billing_ad_draft(uuid) from public, anon, authenticated;
grant execute on function public.billing_ad_draft(uuid) to service_role;

do $$
begin
  if exists (select 1 from public.ad_placements where price_published)
     or exists (select 1 from public.ad_settings where sales_enabled) then
    raise exception 'Post-check failed: no price may be published and sales must be disabled';
  end if;
  if has_table_privilege('anon', 'public.ad_placements', 'select') or has_table_privilege('authenticated', 'public.ad_campaigns', 'insert')
     or has_column_privilege('anon', 'public.ad_campaigns', 'amount_cents', 'select') or has_function_privilege('authenticated', 'public.ad_campaign_mark_paid(uuid,text,text,timestamptz)', 'execute') then
    raise exception 'Post-check failed: grants';
  end if;
end $$;
notify pgrst, 'reload schema';
commit;
