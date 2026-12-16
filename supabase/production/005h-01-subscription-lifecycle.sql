-- Mission 005H: Production SQL 01 of 01 (subscription lifecycle). NOT APPLIED. Run only after the owner's explicit approval, with
-- scripts/production-migrate.mjs (verified project, TLS), after a fresh backup.
--
-- What it adds (additive only; nothing existing is dropped, rewritten or backfilled):
--   * billing_subscriptions  : the ONE current binding per paid subscription: user, shop, Stripe customer, subscription, subscription item,
--                              the price on the item now, the plan PAID FOR (from the last paid invoice) and until when, the real Stripe period,
--                              a pending (unpaid) upgrade, a scheduled downgrade, cancellation flags. billing_checkouts stays the immutable
--                              record of the original purchase (history is kept; its price/amount are never rewritten).
--   * billing_plan_changes   : every upgrade/downgrade request with its Stripe quote, idempotency key and outcome (audit trail).
--   * apply_subscription_state(): the single idempotent writer of subscription state and entitlements. The webhook and the reconciler call it
--                              with data the server has re-read from Stripe. Duplicate events do nothing; an older (late) event can never
--                              change the current state and can never shorten a paid term; rights come ONLY from a paid invoice.
--   * plan change functions (quote, claim, result), the seller's choice of listings to keep, the limit after a downgrade or expiry, reminders.
--   * five more notification kinds (purchase, downgrade scheduled, downgrade reminder, payment recovered, subscription canceled).
-- Applying this file changes no right, hides no listing, sends nothing and starts nothing (post-check below).
begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    or to_regclass('public.billing_sandbox') is not null then
    raise exception 'Expected the verified Production project';
  end if;
  if to_regclass('public.billing_checkouts') is null or to_regclass('public.plan_notifications') is null
    or to_regclass('public.plan_transition_choices') is null
    or not exists (select 1 from public.billing_live_offers where id = 'build') then
    raise exception 'Missing prerequisites (004c-01, 005g-01, 005g-02)';
  end if;
end $$;

-- The platform account of this database (Production: billing_live_configuration; the Sandbox database has its own marker table).
create or replace function public.billing_platform() returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare p text;
begin
  if to_regclass('public.billing_sandbox') is not null then execute 'select platform from public.billing_sandbox limit 1' into p;
  elsif to_regclass('public.billing_live_configuration') is not null then execute 'select platform from public.billing_live_configuration' into p;
  end if;
  return p;
end $$;

alter table public.shops add column if not exists stripe_live_customer_id text;

create table if not exists public.billing_subscriptions (
  checkout_id uuid primary key references public.billing_checkouts(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  user_id uuid not null references public.profiles(id),
  shop_id uuid not null references public.shops(id),
  customer text not null check (customer like 'cus\_%' escape '\'),
  subscription text not null unique check (subscription like 'sub\_%' escape '\'),
  item_id text,
  status text not null,
  price_id text,
  price_plan_id text references public.billing_live_offers(id),
  plan_id text references public.billing_live_offers(id) check (plan_id is null or plan_id in ('build','pro','business')),
  paid_until timestamptz,
  paid_invoice text,
  paid_invoice_created bigint not null default 0,
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  cancel_at timestamptz,
  canceled_at timestamptz,
  ended_at timestamptz,
  pending_plan_id text references public.billing_live_offers(id),
  pending_expires_at timestamptz,
  schedule_id text,
  scheduled_plan_id text references public.billing_live_offers(id),
  scheduled_at timestamptz,
  latest_invoice text,
  latest_invoice_status text,
  last_event bigint not null default 0  -- milliseconds: when the applied state was read from Stripe
);
-- one current (not ended) subscription per user
create unique index if not exists billing_subscriptions_one_current on public.billing_subscriptions (user_id)
  where status not in ('canceled','incomplete_expired');
create index if not exists billing_subscriptions_shop on public.billing_subscriptions (shop_id);

create table if not exists public.billing_plan_changes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  checkout_id uuid not null references public.billing_checkouts(id),
  user_id uuid not null references public.profiles(id),
  shop_id uuid not null references public.shops(id),
  kind text not null check (kind in ('upgrade','downgrade')),
  from_plan text not null references public.billing_live_offers(id),
  to_plan text not null references public.billing_live_offers(id) check (to_plan in ('build','pro','business')),
  to_price text not null check (to_price like 'price\_%' escape '\'),
  attempt uuid not null,
  proration_date bigint,
  quoted_amount integer check (quoted_amount is null or quoted_amount >= 0),
  next_amount integer check (next_amount is null or next_amount >= 0),
  effective_at timestamptz,
  state text not null default 'quoted' check (state in ('quoted','processing','pending_payment','scheduled','applied','failed','expired','canceled')),
  invoice text,
  schedule_id text,
  error text,
  unique (user_id, attempt)
);
-- at most one change in flight per subscription: two concurrent upgrade/downgrade requests cannot both proceed
create unique index if not exists billing_plan_changes_one_open on public.billing_plan_changes (checkout_id)
  where state in ('processing','pending_payment','scheduled');

alter table public.billing_subscriptions enable row level security;
alter table public.billing_plan_changes enable row level security;
revoke all on public.billing_subscriptions, public.billing_plan_changes from public, anon, authenticated;
grant select on public.billing_subscriptions, public.billing_plan_changes to service_role;

alter table public.plan_notifications drop constraint if exists plan_notifications_kind_check;
alter table public.plan_notifications add constraint plan_notifications_kind_check check (kind in (
  'grace_started','grace_15d','grace_7d','grace_24h','limit_applied','listings_hidden','upgrade_ok','subscription_expiring','payment_failed',
  'purchase_ok','downgrade_scheduled','downgrade_reminder','payment_recovered','subscription_canceled'));

create or replace function public.billing_plan_rank(p_plan text) returns integer
language sql immutable set search_path = pg_temp as $$
  select case p_plan when 'build' then 1 when 'pro' then 2 when 'business' then 3 else 0 end
$$;

-- The limit a shop would have with a given paid offer (NULL offer = no paid subscription), by the same rules as shop_current_cap:
-- before the transition is enforced the legacy plan limit applies, after it the final Free limit; inherited paid rights are never reduced.
create or replace function public.shop_cap_with_offer(p_shop uuid, p_offer text) returns integer
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s record; legacy_id text; legacy_cap integer; free_cap integer; offer_cap integer; base integer;
begin
  select * into s from public.shops where id = p_shop;
  if not found then return null; end if;
  legacy_id := case when s.plan_expires_at <= now() or s.plan_starts_at > now() then 'free' else s.plan_id end;
  select max_listings into legacy_cap from public.plans where id = legacy_id;
  if public.plan_transition_phase() = 'enforced' then
    select max_listings into free_cap from public.billing_live_offers where id = 'free';
    base := case when legacy_id is distinct from 'free' then legacy_cap else free_cap end;
  else
    base := legacy_cap;
  end if;
  if p_offer is null then return base; end if;
  select max_listings into offer_cap from public.billing_live_offers where id = p_offer;
  return case when base is null or offer_cap is null then null else greatest(base, offer_cap) end;
end $$;

-- Hides the active listings above the shop's CURRENT limit (the seller's chosen listings first, then the newest). Never deletes, never touches
-- archived or moderator-returned listings (they are not active). Used after a downgrade takes effect and after a paid term ends.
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

-- The seller chooses which listings stay active when a scheduled downgrade takes effect (same keep-list as the transition).
create or replace function public.billing_keep_choose(p_user uuid, p_listings uuid[]) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.billing_subscriptions%rowtype; target integer; n integer;
begin
  select * into s from public.billing_subscriptions where user_id = p_user and status not in ('canceled','incomplete_expired') for update;
  if not found or s.scheduled_plan_id is null then raise exception 'Няма насрочена смяна на плана.' using errcode = 'P0001'; end if;
  target := public.shop_cap_with_offer(s.shop_id, s.scheduled_plan_id);
  n := coalesce(cardinality(p_listings), 0);
  if (select count(distinct x) from unnest(coalesce(p_listings, '{}')) x) <> n then raise exception 'Duplicate listing in selection' using errcode = 'P0001'; end if;
  if target is not null and n > target then raise exception 'Избрани са повече обяви от новия лимит.' using errcode = 'P0001'; end if;
  if exists (select 1 from unnest(coalesce(p_listings, '{}')) x where not exists (
      select 1 from public.listings l where l.id = x and l.shop_id = s.shop_id and not l.is_request_order and l.archived_at is null
        and l.moderation_status is distinct from 'flagged' and (l.is_active or l.hidden_reason = 'plan_limit'))) then
    raise exception 'Невалидна обява в избора.' using errcode = 'P0001';
  end if;
  delete from public.plan_transition_choices where shop_id = s.shop_id;
  insert into public.plan_transition_choices (shop_id, listing_id) select s.shop_id, x from unnest(coalesce(p_listings, '{}')) x;
  return n;
end $$;

-- ===== plan changes: quote -> claim (exactly one in flight) -> result
create or replace function public.billing_change_quote(p_user uuid, p_kind text, p_to_plan text, p_to_price text, p_attempt uuid,
  p_proration_date bigint, p_quoted integer, p_next_amount integer, p_effective_at timestamptz) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.billing_subscriptions%rowtype; existing public.billing_plan_changes%rowtype; cid uuid;
begin
  select * into existing from public.billing_plan_changes where user_id = p_user and attempt = p_attempt;
  if found then
    if existing.kind <> p_kind or existing.to_plan <> p_to_plan then raise exception 'Attempt reused' using errcode = 'P0001'; end if;
    return existing.id;
  end if;
  select * into s from public.billing_subscriptions where user_id = p_user and status not in ('canceled','incomplete_expired') for update;
  if not found then raise exception 'Няма активен абонамент.' using errcode = 'P0001'; end if;
  if s.status <> 'active' or s.plan_id is null or s.paid_until is null or s.paid_until <= now() then
    raise exception 'Абонаментът не е активен и платен.' using errcode = 'P0001'; end if;
  if s.pending_plan_id is not null then raise exception 'Има започнато доплащане. Довърши го или изчакай да изтече.' using errcode = 'P0001'; end if;
  if p_kind = 'upgrade' then
    if public.billing_plan_rank(p_to_plan) <= public.billing_plan_rank(s.plan_id) or s.price_plan_id is distinct from s.plan_id then
      raise exception 'Това не е преминаване към по-висок план.' using errcode = 'P0001'; end if;
    if s.schedule_id is not null or s.scheduled_plan_id is not null then
      raise exception 'Първо отмени насроченото преминаване към по-нисък план.' using errcode = 'P0001'; end if;
    if s.cancel_at_period_end then raise exception 'Първо възстанови абонамента.' using errcode = 'P0001'; end if;
  elsif p_kind = 'downgrade' then
    if public.billing_plan_rank(p_to_plan) >= public.billing_plan_rank(s.plan_id) then
      raise exception 'Това не е преминаване към по-нисък план.' using errcode = 'P0001'; end if;
    if s.schedule_id is not null or s.scheduled_plan_id is not null then
      raise exception 'Вече има насрочена смяна на плана.' using errcode = 'P0001'; end if;
    if s.cancel_at_period_end then raise exception 'Абонаментът вече е прекратен в края на периода.' using errcode = 'P0001'; end if;
  else
    raise exception 'Invalid change' using errcode = 'P0001';
  end if;
  insert into public.billing_plan_changes (checkout_id, user_id, shop_id, kind, from_plan, to_plan, to_price, attempt, proration_date,
      quoted_amount, next_amount, effective_at)
    values (s.checkout_id, p_user, s.shop_id, p_kind, s.plan_id, p_to_plan, p_to_price, p_attempt, p_proration_date, p_quoted, p_next_amount, p_effective_at)
    returning id into cid;
  return cid;
end $$;

-- Moves a quote to "processing". Only the owner, only a fresh quote (15 minutes), only one change in flight (unique index). Returns what the
-- server needs for the Stripe call; the Stripe call is made with an idempotency key derived from the change id, so a repeated click or a
-- retried request can never create a second charge.
create or replace function public.billing_change_claim(p_user uuid, p_change uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.billing_plan_changes%rowtype; s public.billing_subscriptions%rowtype;
begin
  select * into c from public.billing_plan_changes where id = p_change and user_id = p_user for update;
  if not found then raise exception 'Not found' using errcode = 'P0002'; end if;
  if c.state <> 'quoted' then
    return jsonb_build_object('change', c.id, 'state', c.state, 'claimed', false);
  end if;
  if c.created_at < now() - interval '15 minutes' then
    update public.billing_plan_changes set state = 'expired', updated_at = now(), error = 'quote expired' where id = c.id;
    raise exception 'Офертата за смяна изтече. Прегледай я отново.' using errcode = 'P0001';
  end if;
  select * into s from public.billing_subscriptions where checkout_id = c.checkout_id for update;
  if s.status <> 'active' or s.plan_id is distinct from c.from_plan or s.pending_plan_id is not null
     or (c.kind = 'upgrade' and (s.scheduled_plan_id is not null or s.cancel_at_period_end))
     or (c.kind = 'downgrade' and (s.scheduled_plan_id is not null or s.cancel_at_period_end)) then
    update public.billing_plan_changes set state = 'canceled', updated_at = now(), error = 'subscription changed' where id = c.id;
    raise exception 'Абонаментът се промени. Прегледай отново.' using errcode = 'P0001';
  end if;
  begin
    update public.billing_plan_changes set state = 'processing', updated_at = now() where id = c.id;
  exception when unique_violation then
    raise exception 'Вече има смяна на плана в процес.' using errcode = 'P0001';
  end;
  return jsonb_build_object('change', c.id, 'state', 'processing', 'claimed', true, 'kind', c.kind, 'subscription', s.subscription,
    'item', s.item_id, 'customer', s.customer, 'to_plan', c.to_plan, 'to_price', c.to_price, 'from_price', s.price_id,
    'proration_date', c.proration_date, 'quoted', c.quoted_amount, 'period_end', s.current_period_end, 'checkout', c.checkout_id);
end $$;

-- Records what Stripe answered. Rights are NOT changed here: they change only in apply_subscription_state, from a paid invoice.
create or replace function public.billing_change_result(p_change uuid, p_state text, p_invoice text, p_schedule text, p_error text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.billing_plan_changes%rowtype; s public.billing_subscriptions%rowtype;
begin
  select * into c from public.billing_plan_changes where id = p_change for update;
  if not found then raise exception 'Not found' using errcode = 'P0002'; end if;
  if p_state not in ('pending_payment','scheduled','applied','failed','canceled') then raise exception 'Invalid state'; end if;
  -- a webhook may already have finished the change: never move a finished change backwards
  if c.state in ('applied','failed','expired','canceled') then return; end if;
  update public.billing_plan_changes set state = p_state, invoice = coalesce(p_invoice, invoice), schedule_id = coalesce(p_schedule, schedule_id),
    error = p_error, updated_at = now() where id = c.id;
  if p_state = 'scheduled' then
    select * into s from public.billing_subscriptions where checkout_id = c.checkout_id for update;
    update public.billing_subscriptions set schedule_id = coalesce(p_schedule, schedule_id), scheduled_plan_id = c.to_plan,
      scheduled_at = coalesce(c.effective_at, current_period_end), updated_at = now() where checkout_id = c.checkout_id;
    perform public.plan_notify(c.shop_id, 'downgrade_scheduled', 'down:sched:' || c.id, jsonb_build_object('plan_id', c.to_plan,
      'from_plan', c.from_plan, 'effective_at', coalesce(c.effective_at, s.current_period_end), 'amount', c.next_amount,
      'affected', greatest(0, (select count(*) from public.listings where shop_id = c.shop_id and is_active and not is_request_order)
        - coalesce(public.shop_cap_with_offer(c.shop_id, c.to_plan), 1000000))));
    -- scheduled less than 7 days ahead: the seller gets the reminder right away (same key as the daily cycle, so it is sent once)
    if coalesce(c.effective_at, s.current_period_end) <= now() + interval '7 days' then
      perform public.plan_notify(c.shop_id, 'downgrade_reminder', 'down:remind:' || c.checkout_id || ':' || coalesce(c.effective_at, s.current_period_end)::text,
        jsonb_build_object('plan_id', c.to_plan, 'effective_at', coalesce(c.effective_at, s.current_period_end),
          'affected', greatest(0, (select count(*) from public.listings where shop_id = c.shop_id and is_active and not is_request_order)
            - coalesce(public.shop_cap_with_offer(c.shop_id, c.to_plan), 1000000))));
    end if;
  elsif p_state = 'pending_payment' and c.kind = 'upgrade' then
    update public.billing_subscriptions set pending_plan_id = c.to_plan, updated_at = now() where checkout_id = c.checkout_id;
  end if;
end $$;

-- The seller cancelled a scheduled downgrade (after Stripe released the schedule).
create or replace function public.billing_downgrade_canceled(p_user uuid, p_schedule text) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.billing_subscriptions%rowtype; n integer;
begin
  select * into s from public.billing_subscriptions where user_id = p_user and status not in ('canceled','incomplete_expired') for update;
  if not found then return 0; end if;
  if s.schedule_id is distinct from p_schedule then raise exception 'Schedule mismatch' using errcode = 'P0001'; end if;
  update public.billing_subscriptions set schedule_id = null, scheduled_plan_id = null, scheduled_at = null, updated_at = now() where checkout_id = s.checkout_id;
  update public.billing_plan_changes set state = 'canceled', updated_at = now() where checkout_id = s.checkout_id and state = 'scheduled';
  get diagnostics n = row_count;
  delete from public.plan_transition_choices where shop_id = s.shop_id and public.plan_transition_phase() = 'not_started';
  return n;
end $$;

-- ===== the single writer of subscription state and rights
-- p_data (built by the server from objects it re-read from Stripe and verified): subscription, customer, status, item, price, price_plan,
-- period_start, period_end, cancel_at_period_end, cancel_at, canceled_at, ended_at, pending_plan, pending_expires_at, schedule,
-- scheduled_plan, scheduled_at, latest_invoice, latest_invoice_status, paid = {invoice, created, plan, until, amount} (the last PAID invoice
-- and the end of the period it pays for) or null.
create or replace function public.apply_subscription_state(p_account text, p_event text, p_type text, p_created bigint, p_ref uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b public.billing_checkouts%rowtype; s public.billing_subscriptions%rowtype; prev public.billing_subscriptions%rowtype;
  sub text := p_data->>'subscription'; paid jsonb := nullif(p_data->'paid', 'null'::jsonb); ended boolean; fresh boolean; existed boolean;
  v_until timestamptz; v_created bigint; v_plan text; cap_before integer; cap_after integer; known boolean;
  hidden integer := 0; reactivated integer := 0; ch record; ts timestamptz; observed bigint;
  ep timestamptz := to_timestamp(nullif(p_data->>'period_end','')::bigint);
begin
  select * into strict b from public.billing_checkouts where id = p_ref for update;
  if b.kind <> 'subscription' or p_account is distinct from public.billing_platform() or b.customer is distinct from p_data->>'customer'
     or sub is null or sub not like 'sub\_%' escape '\' or (b.subscription is not null and b.subscription <> sub) or b.shop_id is null then
    raise exception 'Invalid billing binding';
  end if;
  insert into public.billing_events values (p_account, p_event, p_type, p_created, p_ref, p_data) on conflict do nothing;
  if not found then return jsonb_build_object('duplicate', true); end if;
  if paid is not null and paid->>'invoice' is not null then
    insert into public.billing_objects as o values (p_account, paid->>'invoice', b.id, (paid->>'created')::bigint, paid)
      on conflict (account, object_id) do update set snapshot = excluded.snapshot, created = excluded.created where o.ref = excluded.ref;
  end if;
  if paid is not null and (paid->>'plan' not in ('build','pro','business') or (paid->>'until') is null) then raise exception 'Invalid paid invoice'; end if;

  perform 1 from public.shops where id = b.shop_id for update;
  select c.cap_value, c.shop_exists into cap_before, known from public.shop_current_cap(b.shop_id) c;

  select * into s from public.billing_subscriptions where checkout_id = b.id for update;
  existed := found; prev := s;
  if not existed then
    insert into public.billing_subscriptions (checkout_id, user_id, shop_id, customer, subscription, status, last_event)
      values (b.id, b.user_id, b.shop_id, b.customer, sub, coalesce(p_data->>'status', 'incomplete'), 0)
      returning * into s;
  end if;
  -- The server always re-reads the subscription from Stripe, so the order that matters is WHEN it was read (observed_ms), not when the event
  -- was created: a state read earlier never overwrites a state read later.
  observed := coalesce(nullif(p_data->>'observed_ms','')::bigint, p_created * 1000);
  fresh := observed >= s.last_event;
  if fresh then
    update public.billing_subscriptions set
      status = coalesce(p_data->>'status', status), item_id = coalesce(p_data->>'item', item_id), price_id = coalesce(p_data->>'price', price_id),
      price_plan_id = coalesce(p_data->>'price_plan', price_plan_id),
      current_period_start = coalesce(to_timestamp(nullif(p_data->>'period_start','')::bigint), current_period_start),
      current_period_end = coalesce(ep, current_period_end),
      cancel_at_period_end = coalesce((p_data->>'cancel_at_period_end')::boolean, false),
      cancel_at = to_timestamp(nullif(p_data->>'cancel_at','')::bigint),
      canceled_at = to_timestamp(nullif(p_data->>'canceled_at','')::bigint),
      ended_at = to_timestamp(nullif(p_data->>'ended_at','')::bigint),
      pending_plan_id = case when p_data ? 'pending_plan' then p_data->>'pending_plan' else pending_plan_id end,
      pending_expires_at = to_timestamp(nullif(p_data->>'pending_expires_at','')::bigint),
      schedule_id = p_data->>'schedule', scheduled_plan_id = p_data->>'scheduled_plan',
      scheduled_at = to_timestamp(nullif(p_data->>'scheduled_at','')::bigint),
      latest_invoice = coalesce(p_data->>'latest_invoice', latest_invoice), latest_invoice_status = coalesce(p_data->>'latest_invoice_status', latest_invoice_status),
      last_event = observed, updated_at = now()
    where checkout_id = b.id returning * into s;
  end if;

  -- rights: only from a paid invoice, only forward (a late or older invoice never replaces a newer one, never shortens the term)
  if paid is not null then
    v_until := to_timestamp((paid->>'until')::bigint); v_created := (paid->>'created')::bigint; v_plan := paid->>'plan';
    -- same period end, another invoice: only an upgrade is paid in the middle of a period (downgrades start a new period), so the newer
    -- invoice wins and, at the same second, the higher plan.
    if s.paid_until is null or v_until > s.paid_until or (v_until = s.paid_until and s.paid_invoice is distinct from paid->>'invoice'
        and (v_created > s.paid_invoice_created or (v_created = s.paid_invoice_created and public.billing_plan_rank(v_plan) > public.billing_plan_rank(s.plan_id)))) then
      update public.billing_subscriptions set plan_id = v_plan, paid_until = greatest(v_until, coalesce(s.paid_until, v_until)),
        paid_invoice = paid->>'invoice', paid_invoice_created = v_created, updated_at = now()
        where checkout_id = b.id returning * into s;
    end if;
  end if;
  ended := s.status in ('canceled','incomplete_expired');
  if ended then
    ts := coalesce(s.ended_at, to_timestamp(p_created));
    -- (an UPDATE ... RETURNING INTO that matches no row would null the record, so the conditions sit inside the expressions)
    update public.billing_subscriptions set paid_until = case when paid_until is null then null else least(paid_until, greatest(ts, now())) end,
      pending_plan_id = null, updated_at = now()  -- an upgrade waiting for payment can no longer be paid
      where checkout_id = b.id returning * into s;
  end if;

  update public.billing_checkouts set subscription = sub, billing_status = s.status, last_event = greatest(last_event, p_created),
    state = case when ended then 'canceled' when s.plan_id is not null and state = 'pending' then 'paid' else state end
    where id = b.id;

  if ended then
    update public.shops set stripe_live_subscription_id = null, billing_live_plan_until = s.paid_until
      where id = b.shop_id and stripe_live_subscription_id = sub;
  elsif s.plan_id is not null and s.paid_until is not null then
    update public.shops set billing_live_plan_id = s.plan_id, stripe_live_customer_id = b.customer, stripe_live_subscription_id = sub,
        billing_live_plan_until = s.paid_until
      where id = b.shop_id and owner_id = b.user_id and (stripe_live_subscription_id is null or stripe_live_subscription_id = sub);
    if not found then raise exception 'Subscription owner changed'; end if;
  end if;

  select c.cap_value into cap_after from public.shop_current_cap(b.shop_id) c;
  if coalesce(known, false) then
    if (cap_after is null and cap_before is not null) or (cap_after > cap_before) then
      reactivated := public.plan_transition_reactivate(b.shop_id);
    elsif (cap_before is null and cap_after is not null) or (cap_after < cap_before) then
      hidden := public.billing_enforce_shop_limit(b.shop_id);
    end if;
  end if;

  -- plan changes follow the paid state
  for ch in select * from public.billing_plan_changes where checkout_id = b.id and state in ('processing','pending_payment','scheduled') for update loop
    if ch.kind = 'upgrade' and s.plan_id = ch.to_plan then
      update public.billing_plan_changes set state = 'applied', updated_at = now() where id = ch.id;
      update public.billing_subscriptions set pending_plan_id = case when pending_plan_id = ch.to_plan then null else pending_plan_id end
        where checkout_id = b.id returning * into s;
    elsif ch.kind = 'upgrade' and ch.state = 'pending_payment' and fresh and s.pending_plan_id is null and s.price_plan_id is distinct from ch.to_plan then
      update public.billing_plan_changes set state = 'failed', updated_at = now(), error = coalesce(error, 'payment not completed') where id = ch.id;
    elsif ch.kind = 'upgrade' and ended then
      update public.billing_plan_changes set state = 'failed', updated_at = now(), error = 'subscription ended' where id = ch.id;
    -- a downgrade is applied once Stripe switched the price at the scheduled date (Stripe moves the price and period before the renewal
    -- invoice is paid) or once a paid invoice covers the lower plan; the right itself still follows the paid invoice
    elsif ch.kind = 'downgrade' and ch.state = 'scheduled' and not ended and ((s.plan_id = ch.to_plan and s.paid_until > coalesce(ch.effective_at, '-infinity'))
        or (s.price_plan_id = ch.to_plan and ch.effective_at is not null and s.current_period_start >= ch.effective_at)) then
      update public.billing_plan_changes set state = 'applied', updated_at = now() where id = ch.id;
    elsif ch.kind = 'downgrade' and ch.state = 'scheduled' and (ended or (fresh and s.schedule_id is null and s.scheduled_plan_id is null)) then
      update public.billing_plan_changes set state = 'canceled', updated_at = now(), error = case when ended then 'subscription ended' else 'schedule released' end where id = ch.id;
    end if;
  end loop;

  -- notifications (deduplicated by key; inside the same transaction as the state they describe)
  if prev.plan_id is null and s.plan_id is not null then
    perform public.plan_notify(b.shop_id, 'purchase_ok', 'sub:purchase:' || b.id, jsonb_build_object('plan_id', s.plan_id,
      'max_listings', (select max_listings from public.billing_live_offers where id = s.plan_id), 'until', s.paid_until));
  end if;
  if existed and prev.plan_id is not null and s.plan_id is not null and public.billing_plan_rank(s.plan_id) > public.billing_plan_rank(prev.plan_id) then
    perform public.plan_notify(b.shop_id, 'upgrade_ok', 'upgrade:' || s.paid_invoice, jsonb_build_object('plan_id', s.plan_id,
      'max_listings', (select max_listings from public.billing_live_offers where id = s.plan_id), 'until', s.paid_until));
  end if;
  if fresh and s.status in ('past_due','unpaid') and p_type in ('invoice.payment_failed','reconcile') and s.latest_invoice is not null then
    perform public.plan_notify(b.shop_id, 'payment_failed', 'invoice:fail:' || s.latest_invoice, jsonb_build_object('plan_id', s.plan_id, 'until', s.paid_until));
  end if;
  if existed and prev.status in ('past_due','unpaid') and s.status = 'active' and s.paid_invoice is distinct from prev.paid_invoice then
    perform public.plan_notify(b.shop_id, 'payment_recovered', 'invoice:ok:' || s.paid_invoice, jsonb_build_object('plan_id', s.plan_id, 'until', s.paid_until));
  end if;
  if fresh and s.cancel_at_period_end and not ended and not coalesce(prev.cancel_at_period_end, false) then
    perform public.plan_notify(b.shop_id, 'subscription_expiring', 'sub:exp:' || sub || ':' || coalesce(s.current_period_end::text, ''),
      jsonb_build_object('plan_id', s.plan_id, 'until', s.paid_until));
  end if;
  if ended and (not existed or prev.status not in ('canceled','incomplete_expired')) then
    perform public.plan_notify(b.shop_id, 'subscription_canceled', 'sub:end:' || sub, jsonb_build_object('plan_id', prev.plan_id, 'until', s.paid_until));
  end if;

  return jsonb_build_object('duplicate', false, 'fresh', fresh, 'status', s.status, 'plan', s.plan_id, 'paid_until', s.paid_until,
    'cap_before', cap_before, 'cap_after', cap_after, 'hidden', hidden, 'reactivated', reactivated);
end $$;

-- Daily safety net: a paid term that ended without a final Stripe event (e.g. still being retried) loses its rights by date alone (the cap
-- functions check paid_until); this hides what is above the limit now, and sends the reminders before a scheduled downgrade or cancellation.
create or replace function public.billing_lifecycle_cycle(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; hidden integer := 0; reminders integer := 0;
begin
  for r in select distinct s.shop_id from public.billing_subscriptions s
            where s.paid_until is not null and s.paid_until <= p_now and s.paid_until > p_now - interval '60 days' loop
    hidden := hidden + public.billing_enforce_shop_limit(r.shop_id);
  end loop;
  for r in select * from public.billing_subscriptions s where s.status not in ('canceled','incomplete_expired')
            and s.scheduled_plan_id is not null and s.scheduled_at > p_now and s.scheduled_at <= p_now + interval '7 days' loop
    if public.plan_notify(r.shop_id, 'downgrade_reminder', 'down:remind:' || r.checkout_id || ':' || r.scheduled_at::text,
        jsonb_build_object('plan_id', r.scheduled_plan_id, 'effective_at', r.scheduled_at,
          'affected', greatest(0, (select count(*) from public.listings where shop_id = r.shop_id and is_active and not is_request_order)
            - coalesce(public.shop_cap_with_offer(r.shop_id, r.scheduled_plan_id), 1000000)))) then reminders := reminders + 1; end if;
  end loop;
  for r in select * from public.billing_subscriptions s where s.status not in ('canceled','incomplete_expired') and s.cancel_at_period_end
            and s.current_period_end > p_now and s.current_period_end <= p_now + interval '3 days' loop
    if public.plan_notify(r.shop_id, 'subscription_expiring', 'sub:exp-soon:' || r.subscription || ':' || r.current_period_end::text,
        jsonb_build_object('plan_id', r.plan_id, 'until', r.current_period_end)) then reminders := reminders + 1; end if;
  end loop;
  return jsonb_build_object('hidden', hidden, 'reminders', reminders);
end $$;

do $$
declare f text;
begin
  foreach f in array array['billing_platform()','billing_plan_rank(text)','shop_cap_with_offer(uuid,text)','billing_enforce_shop_limit(uuid)',
    'billing_keep_choose(uuid,uuid[])','billing_change_quote(uuid,text,text,text,uuid,bigint,integer,integer,timestamptz)',
    'billing_change_claim(uuid,uuid)','billing_change_result(uuid,text,text,text,text)','billing_downgrade_canceled(uuid,text)',
    'apply_subscription_state(text,text,text,bigint,uuid,jsonb)','billing_lifecycle_cycle(timestamptz)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

do $$
begin
  if exists (select 1 from public.billing_subscriptions) or exists (select 1 from public.billing_plan_changes) then raise exception 'Post-check failed: no subscription may be created by this file'; end if;
  if (select started_at from public.plan_transition where singleton) is not null then raise exception 'Post-check failed: grace period must NOT be started'; end if;
  if has_function_privilege('authenticated', 'public.apply_subscription_state(text,text,text,bigint,uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('anon', 'public.billing_change_claim(uuid,uuid)', 'EXECUTE')
    or has_table_privilege('authenticated', 'public.billing_subscriptions', 'SELECT') then raise exception 'Post-check failed: privileges'; end if;
  if public.billing_platform() is null then raise exception 'Post-check failed: platform account'; end if;
end $$;
notify pgrst,'reload schema';
commit;
-- Rollback: 005h-rollback.sql (non-destructive).
