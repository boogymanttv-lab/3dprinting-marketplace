-- Mission 005J D58 (EXPAND ONLY; apply after 005k-03; every rule and flag stays OFF; the Resend webhook endpoint is inert until its secret is configured).
--  (1) Provider delivery history: email_provider_events (idempotent by the webhook delivery id, no addresses or subjects stored), delivery state on legal_mail_outbox linked by the provider message id,
--      ordered state machine (sent < delayed < delivered < bounced/failed < complained), out-of-order and contradictory events kept as history and flagged.
--  (2) Notices: states queued/sent/delayed/delivered/bounced/failed; an undelivered notice never starts the clock and never makes a case overdue; a bounce or contradiction AFTER the clock started
--      flags the case for an administrator (notice_conflict) with the history intact; a failed/bounced notice can be re-sent once per failure (no duplicates).
--  (3) One e-mail budget for EVERY Resend sender (reserve/commit/release ledger, daily + monthly, priorities).
-- Does not modify 005k-01..03 files. Reversible: 005k-04-rollback.sql (tables archived, functions restored to their 005k-03 definitions).
begin;
do $$
begin
  if current_setting('printingbg.supabase_project_ref', true) = 'gyzjiwuaczfjrkztwjzm'
     and coalesce(current_setting('printingbg.allow_production', true), '') <> 'yes' then
    raise exception 'Not approved for Production';
  end if;
  if to_regclass('public.seller_verification_cases') is null or to_regprocedure('public.legal_mail_claim(integer,integer,integer)') is null then
    raise exception 'Missing 005k-03 prerequisites';
  end if;
end $$;

-- ===== (1) delivery history
alter table public.legal_mail_outbox add column if not exists provider_message_id text;
alter table public.legal_mail_outbox add column if not exists delivery_state text check (delivery_state in ('sent', 'delayed', 'delivered', 'bounced', 'failed', 'complained'));
alter table public.legal_mail_outbox add column if not exists delivery_at timestamptz;
alter table public.legal_mail_outbox add column if not exists delivery_conflict boolean not null default false;
create unique index if not exists legal_mail_outbox_provider_message on public.legal_mail_outbox(provider_message_id) where provider_message_id is not null;

create table if not exists public.email_provider_events (
  id uuid primary key default gen_random_uuid(),
  svix_id text not null unique,
  event_type text not null,
  provider_message_id text not null,
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  outbox_id uuid references public.legal_mail_outbox(id),
  outcome text not null default 'orphan' check (outcome in ('applied', 'history_only', 'conflict', 'orphan', 'tracked')),
  source text,
  bounce_type text check (length(bounce_type) <= 40),
  bounce_subtype text check (length(bounce_subtype) <= 60)
);
create index if not exists email_provider_events_msg on public.email_provider_events(provider_message_id, occurred_at);
create index if not exists email_provider_events_recent on public.email_provider_events(received_at desc);
alter table public.email_provider_events add column if not exists source text;
do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid = 'public.email_provider_events'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%orphan%' loop execute format('alter table public.email_provider_events drop constraint %I', c.conname); end loop;
  alter table public.email_provider_events add constraint email_provider_events_outcome_check check (outcome in ('applied', 'history_only', 'conflict', 'orphan', 'tracked'));
end $$;
alter table public.email_provider_events enable row level security;
revoke all on public.email_provider_events from anon, authenticated;
grant select on public.email_provider_events to service_role;

create or replace function public.email_state_rank(p_state text) returns integer language sql immutable as $$
  select case p_state when 'sent' then 1 when 'delayed' then 2 when 'delivered' then 3 when 'bounced' then 4 when 'failed' then 4 when 'complained' then 5 else 0 end $$;
create or replace function public.email_event_state(p_type text) returns text language sql immutable as $$
  select case p_type when 'email.sent' then 'sent' when 'email.delivery_delayed' then 'delayed' when 'email.delivered' then 'delivered' when 'email.bounced' then 'bounced'
    when 'email.suppressed' then 'bounced' when 'email.failed' then 'failed' when 'email.complained' then 'complained' else null end $$;

-- Applies one provider state to one outbox row. Higher rank wins; everything is kept in email_provider_events. Returns 'applied' | 'history_only' | 'conflict'.
create or replace function public.legal_mail_apply_delivery(p_outbox uuid, p_state text, p_occurred timestamptz) returns text
language plpgsql security definer set search_path = public as $$
declare o public.legal_mail_outbox; cur integer; nw integer := public.email_state_rank(p_state); res text := 'applied'; was_delivered boolean;
begin
  select * into o from public.legal_mail_outbox where id = p_outbox for update;
  if not found then return 'history_only'; end if;
  cur := public.email_state_rank(o.delivery_state); was_delivered := o.delivered_at is not null or o.delivery_state = 'delivered';
  if p_state = 'delivered' and o.delivered_at is null then update public.legal_mail_outbox set delivered_at = p_occurred where id = p_outbox; end if;
  if (p_state in ('bounced', 'failed') and was_delivered) or (p_state = 'delivered' and o.delivery_state in ('bounced', 'failed')) then
    update public.legal_mail_outbox set delivery_conflict = true where id = p_outbox; res := 'conflict';
  end if;
  if nw > cur then update public.legal_mail_outbox set delivery_state = p_state, delivery_at = greatest(coalesce(delivery_at, p_occurred), p_occurred) where id = p_outbox;
  elsif res <> 'conflict' then res := 'history_only'; end if;
  return res;
end $$;

create or replace function public.email_ledger_apply(p_id uuid, p_state text, p_occurred timestamptz) returns void language plpgsql security definer set search_path = public as $$
begin
  update public.email_budget_ledger set delivery_state = p_state, delivery_at = greatest(coalesce(delivery_at, p_occurred), p_occurred)
    where id = p_id and public.email_state_rank(p_state) > public.email_state_rank(delivery_state);
end $$;
-- The webhook entry point. Duplicate delivery ids return 'duplicate'; unknown event types 'ignored'; events for a message we do not know (yet) are kept as 'orphan' and applied when the id is linked.
create or replace function public.email_event_apply(p_svix text, p_type text, p_msg text, p_occurred timestamptz, p_bounce text, p_sub text) returns text
language plpgsql security definer set search_path = public as $$
declare st text := public.email_event_state(p_type); oid uuid; res text; ev uuid; lid uuid; lsrc text;
begin
  if st is null then return 'ignored'; end if;
  if p_svix is null or length(p_svix) > 200 or p_msg is null or length(p_msg) > 200 then raise exception 'invalid_event'; end if;
  insert into public.email_provider_events(svix_id, event_type, provider_message_id, occurred_at, bounce_type, bounce_subtype)
    values (p_svix, p_type, p_msg, coalesce(p_occurred, now()), left(p_bounce, 40), left(p_sub, 60)) on conflict (svix_id) do nothing returning id into ev;
  if ev is null then return 'duplicate'; end if;
  select id into oid from public.legal_mail_outbox where provider_message_id = p_msg;
  if oid is null then
    -- internal mail that is not in the legal outbox (order, invoice, plan, ...): matched through the budget ledger by the provider message id; only really unknown ids stay orphans
    select id, source into lid, lsrc from public.email_budget_ledger where provider_message_id = p_msg and state = 'sent' limit 1;
    if lid is null then return 'orphan'; end if;
    perform public.email_ledger_apply(lid, st, coalesce(p_occurred, now()));
    update public.email_provider_events set outcome = 'tracked', source = lsrc where id = ev;
    return 'tracked';
  end if;
  res := public.legal_mail_apply_delivery(oid, st, coalesce(p_occurred, now()));
  update public.email_provider_events set outbox_id = oid, outcome = res, source = 'legal_mail' where id = ev;
  return res;
end $$;

-- Links the provider message id right after sending and applies any events that arrived before the link (webhooks can beat the worker's own update).
create or replace function public.legal_mail_set_provider_id(p_id uuid, p_msg text) returns integer
language plpgsql security definer set search_path = public as $$
declare e record; n integer := 0; res text;
begin
  if p_msg is null or length(p_msg) > 200 then return 0; end if;
  update public.legal_mail_outbox set provider_message_id = p_msg where id = p_id and provider_message_id is null;
  if not found then return 0; end if;
  for e in select * from public.email_provider_events where provider_message_id = p_msg and outbox_id is null order by occurred_at, received_at, id loop
    res := public.legal_mail_apply_delivery(p_id, public.email_event_state(e.event_type), e.occurred_at);
    update public.email_provider_events set outbox_id = p_id, outcome = res where id = e.id; n := n + 1;
  end loop;
  return n;
end $$;

-- ===== (2) notices
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'public.seller_verification_cases'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%notice_state%' loop
    execute format('alter table public.seller_verification_cases drop constraint %I', c.conname);
  end loop;
  alter table public.seller_verification_cases add constraint seller_verification_cases_notice_state_check check (notice_state in ('pending_notice', 'queued', 'sent', 'delayed', 'delivered', 'bounced', 'failed'));
  for c in select conname from pg_constraint where conrelid = 'public.seller_verification_events'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%clock_started%' loop
    execute format('alter table public.seller_verification_events drop constraint %I', c.conname);
  end loop;
  alter table public.seller_verification_events add constraint seller_verification_events_action_check check (action in ('notified', 'reminded', 'evaluated', 'overdue', 'confirmed', 'info_requested', 'closed', 'clock_started', 'notice_failed', 'notice_conflict', 'notice_conflict_resolved'));
end $$;
alter table public.seller_verification_cases add column if not exists notice_conflict_at timestamptz;
alter table public.seller_verification_cases add column if not exists notice_conflict_resolved_at timestamptz;

-- ===== (3) one e-mail budget for every Resend sender
create table if not exists public.email_budget_settings (
  singleton boolean primary key default true check (singleton),
  daily_limit integer not null default 100 check (daily_limit between 0 and 100000),
  monthly_limit integer not null default 3000 check (monthly_limit between 0 and 10000000),
  external_daily integer not null default 5 check (external_daily >= 0),
  external_monthly integer not null default 100 check (external_monthly >= 0),
  updated_at timestamptz not null default now()
);
insert into public.email_budget_settings(singleton) values (true) on conflict do nothing;
create table if not exists public.email_budget_ledger (
  id uuid primary key default gen_random_uuid(),
  source text not null check (length(source) between 1 and 60),
  priority text not null check (priority in ('critical', 'high', 'normal', 'bulk')),
  units integer not null check (units between 1 and 1000),
  state text not null default 'reserved' check (state in ('reserved', 'sent', 'released', 'expired')),
  idem_key text,
  delivery_state text,
  delivery_at timestamptz,
  reserved_until timestamptz not null,
  provider_message_id text,
  created_at timestamptz not null default now()
);
alter table public.email_budget_ledger add column if not exists idem_key text;
alter table public.email_budget_ledger add column if not exists delivery_state text;
alter table public.email_budget_ledger add column if not exists delivery_at timestamptz;
do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid = 'public.email_budget_ledger'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%released%' loop execute format('alter table public.email_budget_ledger drop constraint %I', c.conname); end loop;
  alter table public.email_budget_ledger add constraint email_budget_ledger_state_check check (state in ('reserved', 'sent', 'released', 'expired'));
end $$;
create index if not exists email_budget_ledger_key on public.email_budget_ledger(idem_key) where idem_key is not null;
create index if not exists email_budget_ledger_provider on public.email_budget_ledger(provider_message_id) where provider_message_id is not null;
create index if not exists email_budget_ledger_day on public.email_budget_ledger(created_at) where state <> 'released';
alter table public.email_budget_settings enable row level security;
alter table public.email_budget_ledger enable row level security;
revoke all on public.email_budget_settings, public.email_budget_ledger from anon, authenticated;
grant select on public.email_budget_settings, public.email_budget_ledger to service_role;

create or replace function public.email_budget_used(p_since timestamptz, p_now timestamptz) returns integer language sql stable security definer set search_path = public as $$
  select coalesce(sum(units), 0)::int from public.email_budget_ledger where created_at >= p_since and (state = 'sent' or (state = 'reserved' and created_at > p_now - interval '24 hours')) $$;
create or replace function public.email_budget_share(p_priority text) returns numeric language sql immutable as $$
  select case p_priority when 'critical' then 1.0 when 'high' then 0.9 when 'normal' then 0.75 else 0.5 end $$;

drop function if exists public.email_budget_reserve(text, text, integer, timestamptz);
create or replace function public.email_budget_reserve(p_source text, p_priority text, p_units integer default 1, p_now timestamptz default now(), p_key text default null)
returns table(id uuid, ok boolean, reason text, retry_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare s public.email_budget_settings; ex public.email_budget_ledger; d integer; m integer; dl integer; ml integer; share numeric := public.email_budget_share(p_priority); new_id uuid;
  day0 timestamptz := date_trunc('day', p_now at time zone 'utc') at time zone 'utc'; mon0 timestamptz := date_trunc('month', p_now at time zone 'utc') at time zone 'utc';
begin
  perform pg_advisory_xact_lock(hashtext('email_budget'));
  if p_key is not null then
    select * into ex from public.email_budget_ledger l where l.idem_key = p_key and l.created_at > p_now - interval '24 hours' and l.state in ('reserved', 'sent') order by l.created_at desc limit 1;
    if found then
      update public.email_budget_ledger set reserved_until = p_now + interval '10 minutes' where email_budget_ledger.id = ex.id and state = 'reserved';
      return query select ex.id, true, 'reuse'::text, null::timestamptz; return;
    end if;
  end if;
  select * into s from public.email_budget_settings where singleton;
  d := public.email_budget_used(day0, p_now); m := public.email_budget_used(mon0, p_now);
  dl := floor((s.daily_limit - s.external_daily) * share); ml := floor((s.monthly_limit - s.external_monthly) * share);
  if d + p_units > dl then return query select null::uuid, false, 'daily_quota'::text, day0 + interval '1 day 5 minutes'; return; end if;
  if m + p_units > ml then return query select null::uuid, false, 'monthly_quota'::text, p_now + interval '6 hours'; return; end if;
  insert into public.email_budget_ledger(source, priority, units, reserved_until, idem_key) values (left(p_source, 60), p_priority, p_units, p_now + interval '10 minutes', left(p_key, 200)) returning email_budget_ledger.id into new_id;
  return query select new_id, true, null::text, null::timestamptz;
end $$;
create or replace function public.email_budget_commit(p_id uuid, p_provider text) returns boolean language plpgsql security definer set search_path = public as $$
declare e record; res boolean;
begin
  update public.email_budget_ledger set state = 'sent', provider_message_id = left(p_provider, 200) where id = p_id and state in ('reserved', 'expired'); res := found;
  if res and p_provider is not null then
    for e in select * from public.email_provider_events where provider_message_id = p_provider and outcome = 'orphan' order by occurred_at, received_at, id loop
      perform public.email_ledger_apply(p_id, public.email_event_state(e.event_type), e.occurred_at);
      update public.email_provider_events set outcome = 'tracked', source = (select l.source from public.email_budget_ledger l where l.id = p_id) where public.email_provider_events.id = e.id;
    end loop;
  end if;
  return res;
end $$;
create or replace function public.email_budget_reconcile(p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  -- a reservation whose worker never confirmed stays COUNTED for 24 h (the mail may have been accepted by the provider); after that it is closed as 'expired' (outside the provider's idempotency window)
  update public.email_budget_ledger set state = 'expired' where state = 'reserved' and created_at <= p_now - interval '24 hours'; get diagnostics n = row_count;
  return jsonb_build_object('expired', n, 'stale', (select count(*) from public.email_budget_ledger where state = 'reserved' and reserved_until < p_now - interval '10 minutes'));
end $$;
create or replace function public.email_budget_release(p_id uuid) returns boolean language plpgsql security definer set search_path = public as $$
begin update public.email_budget_ledger set state = 'released' where id = p_id and state = 'reserved'; return found; end $$;
create or replace function public.email_budget_status(p_now timestamptz default now()) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('daily_used', public.email_budget_used(date_trunc('day', p_now at time zone 'utc') at time zone 'utc', p_now), 'daily_limit', s.daily_limit,
    'monthly_used', public.email_budget_used(date_trunc('month', p_now at time zone 'utc') at time zone 'utc', p_now), 'monthly_limit', s.monthly_limit,
    'external_daily', s.external_daily, 'external_monthly', s.external_monthly, 'stale_reserved', (select count(*) from public.email_budget_ledger where state = 'reserved' and reserved_until < p_now - interval '10 minutes')) from public.email_budget_settings s where s.singleton $$;

-- ===== (3b) durable queue for IMPORTANT direct mails (order confirmation, status updates, plan change) when the shared budget is exhausted: nothing is lost, nothing is sent twice.
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'public.billing_cron_runs'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%task%' loop
    execute format('alter table public.billing_cron_runs drop constraint %I', c.conname);
  end loop;
  alter table public.billing_cron_runs add constraint billing_cron_runs_task_check check (task in
    ('reconcile', 'recover', 'limits', 'notify', 'paid-email', 'health', 'webhook', 'legal-mail', 'order-complaints', 'seller-verification', 'email-queue'));
end $$;
create table if not exists public.email_direct_queue (
  id uuid primary key default gen_random_uuid(),
  source text not null check (length(source) between 1 and 60),
  priority text not null check (priority in ('critical', 'high')),
  payload jsonb not null,
  dedupe_key text not null,
  state text not null default 'pending' check (state in ('pending', 'sent', 'failed')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  claimed_until timestamptz,
  provider_message_id text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create unique index if not exists email_direct_queue_pending_dedupe on public.email_direct_queue(dedupe_key) where state = 'pending';
create index if not exists email_direct_queue_due on public.email_direct_queue(next_attempt_at) where state = 'pending';
alter table public.email_direct_queue enable row level security;
revoke all on public.email_direct_queue from anon, authenticated;
grant select on public.email_direct_queue to service_role;

create or replace function public.email_direct_enqueue(p_source text, p_priority text, p_payload jsonb, p_next timestamptz default now()) returns uuid
language plpgsql security definer set search_path = public as $$
declare i uuid; k text := md5(p_payload::text);
begin
  insert into public.email_direct_queue(source, priority, payload, dedupe_key, next_attempt_at) values (left(p_source, 60), p_priority, p_payload, k, coalesce(p_next, now()))
    on conflict (dedupe_key) where state = 'pending' do nothing returning id into i;
  if i is null then select id into i from public.email_direct_queue where dedupe_key = k and state = 'pending'; end if;
  return i;
end $$;
create or replace function public.email_direct_claim(p_limit integer default 10, p_now timestamptz default now()) returns table(id uuid, source text, priority text, payload jsonb, attempts integer)
language plpgsql security definer set search_path = public as $$
begin
  return query with c as (select q.id from public.email_direct_queue q where q.state = 'pending' and q.next_attempt_at <= p_now and (q.claimed_until is null or q.claimed_until < p_now)
      order by (q.priority = 'critical') desc, q.created_at limit greatest(1, least(p_limit, 50)) for update skip locked)
    update public.email_direct_queue q set claimed_until = p_now + interval '5 minutes' from c where q.id = c.id returning q.id, q.source, q.priority, q.payload, q.attempts;
end $$;
-- result: sent (payload erased, provider id kept) | deferred (budget/provider quota: retry later WITHOUT using an attempt) | retry (transient failure, attempt used) | failed (rejected or 6th attempt)
create or replace function public.email_direct_finish(p_id uuid, p_result text, p_provider text default null, p_next timestamptz default null) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if p_result = 'sent' then update public.email_direct_queue set state = 'sent', sent_at = now(), provider_message_id = left(p_provider, 200), payload = '{}'::jsonb, claimed_until = null where id = p_id and state = 'pending';
  elsif p_result = 'deferred' then update public.email_direct_queue set next_attempt_at = coalesce(p_next, now() + interval '30 minutes'), claimed_until = null where id = p_id and state = 'pending';
  elsif p_result = 'retry' then update public.email_direct_queue set attempts = attempts + 1, state = case when attempts + 1 >= 6 then 'failed' else 'pending' end, payload = case when attempts + 1 >= 6 then '{}'::jsonb else payload end,
      next_attempt_at = now() + make_interval(mins => least(240, 5 * power(2, attempts)::int)), claimed_until = null where id = p_id and state = 'pending';
  elsif p_result = 'failed' then update public.email_direct_queue set state = 'failed', attempts = attempts + 1, payload = '{}'::jsonb, claimed_until = null where id = p_id and state = 'pending';
  else raise exception 'invalid_result'; end if;
  return found;
end $$;

-- ===== replaced functions (same signatures)
create or replace function public.seller_verification_status_for(p_reasons text[]) returns text
language sql immutable as $$
  select case when p_reasons && array['stripe_problem', 'entity_type_mismatch', 'no_profile', 'notice_conflict'] then 'needs_review'
              when p_reasons && array['not_declared', 'stripe_not_complete'] then 'awaiting_seller' else 'ready_for_review' end
$$;

create or replace function public.seller_verification_sweep(p_now timestamptz default now(), p_reminder_days integer[] default array[15, 7, 1], p_basis text default 'sent') returns jsonb
language plpgsql security definer set search_path = public as $$
declare c record; r text[]; st text; ch integer := 0; rem integer := 0; od integer := 0; due integer[]; d integer; vs text; ob record; blocked boolean; unconf boolean; ns text; at timestamptz; ev_flushed boolean; started integer := 0;
begin
  for c in select * from public.seller_verification_cases where status in ('awaiting_seller', 'needs_review', 'ready_for_review') order by deadline_at nulls last, id for update loop
    unconf := false;
    select verification_status into vs from public.seller_profiles where shop_id = c.shop_id;
    if vs = 'confirmed' then
      update public.seller_verification_cases set status = 'confirmed', decided_at = p_now, decision_note = 'Потвърден извън процедурата', updated_at = p_now where id = c.id;
      perform public.seller_verification_log(c.id, null, 'system', 'confirmed', 'Статутът вече е потвърден'); continue;
    end if;
    -- notice state from the outbox: queued -> sent -> delivered, or failed (also when there was no address to queue to)
    if c.notice_event_id is not null then
      select (e.notified_at is not null) into ev_flushed from public.seller_verification_events e where e.id = c.notice_event_id;
      select o.state, o.sent_at, o.delivered_at, o.delivery_state, o.delivery_conflict, o.provider_message_id into ob from public.legal_mail_outbox o where o.dedupe_key = 'svev:' || c.notice_event_id::text;
      ns := case when not found then (case when ev_flushed then 'failed' else 'pending_notice' end)
                 when ob.delivery_state = 'bounced' then 'bounced' when ob.delivery_state = 'failed' or ob.state = 'failed' then 'failed'
                 when ob.delivered_at is not null or ob.delivery_state = 'delivered' then 'delivered'
                 when ob.delivery_state = 'delayed' then 'delayed' when ob.state = 'sent' then 'sent' else 'queued' end;
      unconf := found and ob.provider_message_id is not null and ob.delivery_state is distinct from 'delivered' and ob.delivered_at is null and ((ob.delivery_state = 'delayed') or (ob.delivery_state is null and ob.sent_at < p_now - interval '48 hours'));
      if ns is distinct from c.notice_state then
        update public.seller_verification_cases set notice_state = ns, updated_at = p_now where id = c.id; c.notice_state := ns; ch := ch + 1;
        if ns in ('failed', 'bounced') and c.notified_at is null then perform public.seller_verification_log(c.id, null, 'system', 'notice_failed', 'Известието не е доставено; срокът не тече'); end if;
      end if;
      if c.notified_at is null and ns not in ('failed', 'bounced') and ((p_basis = 'queued' and ns in ('queued', 'sent', 'delayed', 'delivered')) or (p_basis = 'sent' and ns in ('sent', 'delayed', 'delivered')) or (p_basis = 'delivered' and ns = 'delivered')) then
        at := coalesce(case when ns = 'delivered' then ob.delivered_at end, ob.sent_at, p_now);
        update public.seller_verification_cases set notified_at = at, deadline_at = at + make_interval(days => c.window_days), updated_at = p_now where id = c.id returning notified_at, deadline_at into c.notified_at, c.deadline_at;
        perform public.seller_verification_log(c.id, null, 'system', 'clock_started', 'Срокът тече от ' || to_char(at, 'YYYY-MM-DD HH24:MI') || ' (' || ns || ')'); started := started + 1;
      end if;
    end if;
    -- a bounce/failure (or contradictory provider events) AFTER the clock started: keep the history, flag the case for an administrator, never overdue/penalty by itself
    if c.notified_at is not null and c.notice_conflict_at is null and c.notice_conflict_resolved_at is null and (c.notice_state in ('failed', 'bounced') or coalesce(ob.delivery_conflict, false)) then
      update public.seller_verification_cases set notice_conflict_at = p_now, updated_at = p_now where id = c.id; c.notice_conflict_at := p_now; ch := ch + 1;
      perform public.seller_verification_log(c.id, null, 'system', 'notice_conflict', 'Противоречиви/негативни данни за доставката след старт на срока; нужен е преглед');
    end if;
    blocked := c.notice_conflict_at is not null or unconf or (c.notified_at is null and c.notice_state in ('failed', 'bounced'));
    r := public.seller_verification_reasons(c.shop_id); st := public.seller_verification_status_for(r);
    if c.notice_state in ('failed', 'bounced') and c.notified_at is null then r := r || 'notice_failed'::text; end if;
    if c.notice_conflict_at is not null then r := r || 'notice_conflict'::text; st := public.seller_verification_status_for(r); end if;
    if c.deadline_at is not null and p_now >= c.deadline_at and not blocked then r := r || 'deadline_passed'::text; end if;
    if r is distinct from c.reasons or st is distinct from c.status then
      update public.seller_verification_cases set reasons = r, status = st, updated_at = p_now where id = c.id; ch := ch + 1;
      perform public.seller_verification_log(c.id, null, 'system', 'evaluated', array_to_string(r, ',') || ' -> ' || st);
    end if;
    if st = 'awaiting_seller' and not blocked and c.deadline_at is not null and p_now < c.deadline_at then
      select array_agg(x order by x) into due from unnest(p_reminder_days) x where p_now >= c.deadline_at - make_interval(days => x) and not (x = any (c.reminders_sent));
      if due is not null then
        d := due[1];
        update public.seller_verification_cases set reminders_sent = reminders_sent || due, updated_at = p_now where id = c.id;
        perform public.seller_verification_log(c.id, null, 'system', 'reminded', 'Остават до ' || d || ' дни'); rem := rem + 1;
      end if;
    end if;
    if c.deadline_at is not null and p_now >= c.deadline_at and c.overdue_at is null and not blocked then
      update public.seller_verification_cases set overdue_at = p_now, updated_at = p_now where id = c.id;
      perform public.seller_verification_log(c.id, null, 'system', 'overdue', 'Срокът изтече; администраторът преглежда случая. Не е наложено ограничение.'); od := od + 1;
    end if;
  end loop;
  return jsonb_build_object('changed', ch, 'reminded', rem, 'overdue', od, 'started', started);
end $$;

create or replace function public.seller_verification_decide(p_case uuid, p_actor uuid, p_role text, p_decision text, p_note text) returns boolean
language plpgsql security definer set search_path = public as $$
declare c public.seller_verification_cases; sp public.seller_profiles;
begin
  if p_decision not in ('confirm', 'request_info', 'close', 'resend_notice', 'resolve_notice_conflict') then raise exception 'invalid_decision'; end if;
  if p_decision <> 'confirm' and coalesce(length(trim(p_note)), 0) < 10 then raise exception 'note_required'; end if;
  select * into c from public.seller_verification_cases where id = p_case and status in ('awaiting_seller', 'needs_review', 'ready_for_review') for update;
  if not found then return false; end if;
  if p_decision = 'confirm' then
    select * into sp from public.seller_profiles where shop_id = c.shop_id;
    if sp.seller_type = 'unset' then raise exception 'not_declared'; end if;
    perform public.seller_set_verification(c.shop_id, 'confirmed', coalesce(nullif(trim(p_note), ''), 'Потвърден от администратор'), p_actor, p_role);
    update public.seller_verification_cases set status = 'confirmed', decided_by = p_actor, decided_at = now(), decision_note = left(p_note, 1000), updated_at = now() where id = p_case;
    perform public.seller_verification_log(p_case, p_actor, 'admin', 'confirmed', p_note);
  elsif p_decision = 'resend_notice' then
    if c.notice_state not in ('failed', 'bounced') then raise exception 'notice_not_failed'; end if;
    update public.seller_verification_cases set notice_event_id = public.seller_verification_log(p_case, p_actor, 'admin', 'notified', 'Повторно известие: ' || left(p_note, 900)), notice_state = 'pending_notice', updated_at = now() where id = p_case;
  elsif p_decision = 'resolve_notice_conflict' then
    if c.notice_conflict_at is null then raise exception 'no_conflict'; end if;
    update public.seller_verification_cases set notice_conflict_at = null, notice_conflict_resolved_at = now(), decided_by = p_actor, decided_at = now(), decision_note = left(p_note, 1000), updated_at = now() where id = p_case;
    perform public.seller_verification_log(p_case, p_actor, 'admin', 'notice_conflict_resolved', p_note);
  elsif p_decision = 'request_info' then
    update public.seller_verification_cases set status = 'awaiting_seller', decided_by = p_actor, decided_at = now(), decision_note = left(p_note, 1000), updated_at = now() where id = p_case;
    perform public.seller_verification_log(p_case, p_actor, 'admin', 'info_requested', p_note);
  else
    update public.seller_verification_cases set status = 'closed', decided_by = p_actor, decided_at = now(), decision_note = left(p_note, 1000), updated_at = now() where id = p_case;
    perform public.seller_verification_log(p_case, p_actor, 'admin', 'closed', p_note);
  end if;
  return true;
end $$;

create or replace function public.legal_health_summary(p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'legal_mail', jsonb_build_object(
      'pending', (select count(*) from public.legal_mail_outbox where state = 'pending'),
      'oldest_pending_seconds', (select extract(epoch from p_now - min(created_at))::bigint from public.legal_mail_outbox where state = 'pending' and (hold_until is null or hold_until <= p_now)),
      'failed_24h', (select count(*) from public.legal_mail_outbox where state = 'failed' and created_at > p_now - interval '1 day'),
      'stuck_claims', (select count(*) from public.legal_mail_outbox where state = 'pending' and claimed_until is not null and claimed_until <= p_now - interval '15 minutes'),
      'sent_today', (select count(*) from public.legal_mail_outbox where state = 'sent' and sent_at >= date_trunc('day', p_now at time zone 'utc') at time zone 'utc'),
      'other_sent_today', public.mail_other_sent_today()),
    'delivery', jsonb_build_object(
      'bounced_24h', (select count(*) from public.legal_mail_outbox where delivery_state in ('bounced', 'failed') and delivery_at > p_now - interval '1 day'),
      'delayed_over_1h', (select count(*) from public.legal_mail_outbox where delivery_state = 'delayed' and delivery_at <= p_now - interval '1 hour'),
      'conflicts', (select count(*) from public.legal_mail_outbox where delivery_conflict),
      'orphan_events', (select count(*) from public.email_provider_events where outbox_id is null and outcome = 'orphan' and received_at <= p_now - interval '1 hour'),
      'sent_without_events', (select count(*) from public.legal_mail_outbox where state = 'sent' and provider_message_id is not null and delivery_state is null and sent_at <= p_now - interval '2 hours'),
      'events_total', (select count(*) from public.email_provider_events),
      'last_event_age_seconds', (select extract(epoch from p_now - max(received_at))::bigint from public.email_provider_events)),
    'budget', public.email_budget_status(p_now),
    'direct_queue', jsonb_build_object('pending', (select count(*) from public.email_direct_queue where state = 'pending'), 'failed_24h', (select count(*) from public.email_direct_queue where state = 'failed' and created_at > p_now - interval '1 day'), 'oldest_pending_seconds', (select extract(epoch from p_now - min(created_at))::bigint from public.email_direct_queue where state = 'pending')),
    'complaints', jsonb_build_object(
      'escalated_waiting', (select count(*) from public.order_complaints where status = 'escalated'),
      'escalated_over_72h', (select count(*) from public.order_complaints where status = 'escalated' and escalated_at <= p_now - interval '72 hours'),
      'unnotified_events', (select count(*) from public.order_complaint_events where notified_at is null and created_at <= p_now - interval '30 minutes')),
    'verification', jsonb_build_object(
      'open', (select count(*) from public.seller_verification_cases where status in ('awaiting_seller', 'needs_review', 'ready_for_review')),
      'overdue', (select count(*) from public.seller_verification_cases where status in ('awaiting_seller', 'needs_review', 'ready_for_review') and overdue_at is not null),
      'review_waiting_over_7d', (select count(*) from public.seller_verification_cases where status in ('needs_review', 'ready_for_review') and updated_at <= p_now - interval '7 days'),
      'notice_failed', (select count(*) from public.seller_verification_cases where status in ('awaiting_seller', 'needs_review', 'ready_for_review') and notice_state in ('failed', 'bounced')),
      'notice_conflicts', (select count(*) from public.seller_verification_cases where status in ('awaiting_seller', 'needs_review', 'ready_for_review') and notice_conflict_at is not null),
      'unnotified_events', (select count(*) from public.seller_verification_events where notified_at is null and created_at <= p_now - interval '30 minutes')))
$$;

update public.legal_rules set config = config || '{"notice_basis_recommended": "delivered"}'::jsonb where key = 'seller_confirmation';

revoke execute on function public.email_state_rank(text), public.email_event_state(text), public.legal_mail_apply_delivery(uuid, text, timestamptz), public.email_event_apply(text, text, text, timestamptz, text, text),
  public.legal_mail_set_provider_id(uuid, text), public.email_budget_used(timestamptz, timestamptz), public.email_budget_share(text), public.email_budget_reserve(text, text, integer, timestamptz, text),
  public.email_budget_commit(uuid, text), public.email_budget_release(uuid), public.email_budget_status(timestamptz), public.email_budget_reconcile(timestamptz), public.email_ledger_apply(uuid, text, timestamptz),
  public.email_direct_enqueue(text, text, jsonb, timestamptz), public.email_direct_claim(integer, timestamptz), public.email_direct_finish(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.email_state_rank(text), public.email_event_state(text), public.legal_mail_apply_delivery(uuid, text, timestamptz), public.email_event_apply(text, text, text, timestamptz, text, text),
  public.legal_mail_set_provider_id(uuid, text), public.email_budget_used(timestamptz, timestamptz), public.email_budget_share(text), public.email_budget_reserve(text, text, integer, timestamptz, text),
  public.email_budget_commit(uuid, text), public.email_budget_release(uuid), public.email_budget_status(timestamptz), public.email_budget_reconcile(timestamptz), public.email_ledger_apply(uuid, text, timestamptz),
  public.email_direct_enqueue(text, text, jsonb, timestamptz), public.email_direct_claim(integer, timestamptz), public.email_direct_finish(uuid, text, text, timestamptz) to service_role;
revoke execute on function public.seller_verification_sweep(timestamptz, integer[], text), public.seller_verification_decide(uuid, uuid, text, text, text), public.legal_health_summary(timestamptz), public.seller_verification_status_for(text[]) from public, anon, authenticated;
grant execute on function public.seller_verification_sweep(timestamptz, integer[], text), public.seller_verification_decide(uuid, uuid, text, text, text), public.legal_health_summary(timestamptz), public.seller_verification_status_for(text[]) to service_role;
notify pgrst, 'reload schema';
commit;
