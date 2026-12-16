-- Mission 005I-C: Production SQL 01 of 01 (automation reliability). NOT APPLIED to Production. Run only after the owner's explicit approval, with
-- scripts/production-migrate.mjs (verified project, TLS), after a fresh backup. Sandbox first.
--
-- Additive only: no table is dropped or rewritten, no existing function is changed, no row is backfilled with a financial meaning.
--   * billing_subscriptions : reconciliation bookkeeping (next check, lease, failures). Rights are never touched here.
--   * billing_checkouts     : recovery bookkeeping for a Checkout whose webhook was missed (next try, lease, attempts).
--   * billing_cron_runs     : one row per scheduled task (last start/success/failure, consecutive failures, aggregate stats; no personal data).
--   * functions (service_role only):
--       billing_reconcile_claim / _finish / _release / _interval   state-aware, leased, oldest-due-first (no starvation)
--       billing_recovery_claim  / billing_recovery_finish                                  pending subscription checkouts without a subscription
--       billing_cron_record                                                                run log
--       plan_notification_defer / order_email_defer                                        put a mail back WITHOUT burning an attempt (quota, recipient guard)
--       billing_email_sweep                                                                dead-letters a plan notification stuck after its last attempt
--       billing_health_summary                                                             aggregate counts only (no addresses, no payloads)
-- Applying this file changes no right, hides no listing, sends nothing, charges nothing and starts nothing.
begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    or to_regclass('public.billing_sandbox') is not null then
    raise exception 'Expected the verified Production project';
  end if;
  if to_regclass('public.billing_subscriptions') is null or to_regclass('public.billing_plan_changes') is null
    or to_regclass('public.plan_notifications') is null or to_regclass('public.order_notifications') is null
    or to_regprocedure('public.apply_subscription_state(text,text,text,bigint,uuid,jsonb)') is null
    or to_regprocedure('public.claim_order_emails(integer)') is null then
    raise exception 'Missing prerequisites (004c-03, 005g-03, 005h-01)';
  end if;
end $$;

-- ===== bookkeeping columns (nullable or defaulted; existing rows keep their meaning)
alter table public.billing_subscriptions
  add column if not exists reconcile_next_at timestamptz not null default now(),
  add column if not exists reconciled_at timestamptz,
  add column if not exists reconcile_lease uuid,
  add column if not exists reconcile_lease_until timestamptz,
  add column if not exists reconcile_failures integer not null default 0,
  add column if not exists reconcile_error text;
create index if not exists billing_subscriptions_reconcile_due on public.billing_subscriptions (reconcile_next_at, checkout_id);

alter table public.billing_checkouts
  add column if not exists recover_next_at timestamptz,
  add column if not exists recover_lease_until timestamptz,
  add column if not exists recover_attempts integer not null default 0;
create index if not exists billing_checkouts_recover on public.billing_checkouts (created_at)
  where kind = 'subscription' and state = 'pending';

create table if not exists public.billing_cron_runs (
  task text primary key check (task in ('reconcile','recover','limits','notify','paid-email','health','webhook')),
  last_started_at timestamptz,
  last_success_at timestamptz,
  last_failure_at timestamptz,
  consecutive_failures integer not null default 0,
  runs bigint not null default 0,
  last_error text,
  last_stats jsonb not null default '{}'::jsonb
);
alter table public.billing_cron_runs enable row level security;
revoke all on public.billing_cron_runs from public, anon, authenticated;
grant select on public.billing_cron_runs to service_role;

-- ===== how often a subscription needs to be looked at again (risk first; healthy ones rarely)
--   15 min : something unpaid or in flight (pending upgrade, past_due/unpaid/incomplete, open invoice, change in flight, paid term already over)
--   1 hour : ends or changes soon (cancel at period end, scheduled downgrade, period ends within 3 days)
--   6 hours: healthy
--   1 day  : ended within the last 7 days (a late event could still arrive); NULL afterwards = never again
create or replace function public.billing_reconcile_interval(s public.billing_subscriptions, p_now timestamptz default now())
returns interval language plpgsql stable set search_path = public, pg_temp as $$
begin
  if s.status in ('canceled','incomplete_expired') then
    if coalesce(s.ended_at, s.updated_at) > p_now - interval '7 days' then return interval '1 day'; end if;
    return null;
  end if;
  if s.pending_plan_id is not null or s.status in ('past_due','unpaid','incomplete','paused') or s.latest_invoice_status in ('open','uncollectible')
     or (s.paid_until is not null and s.paid_until <= p_now)
     or exists (select 1 from public.billing_plan_changes c where c.checkout_id = s.checkout_id and c.state in ('processing','pending_payment')) then
    return interval '15 minutes';
  end if;
  if s.cancel_at_period_end or s.schedule_id is not null or s.scheduled_plan_id is not null
     or coalesce(s.current_period_end, p_now) <= p_now + interval '3 days' then
    return interval '1 hour';
  end if;
  return interval '6 hours';
end $$;

-- Claims due subscriptions: oldest due first (so a row can never be starved by newer risky ones: every checked row moves to the back of the queue),
-- with a 5-minute lease (a crashed worker's rows become claimable again). Concurrent workers skip rows locked by each other.
create or replace function public.billing_reconcile_claim(p_limit integer default 10, p_now timestamptz default now())
returns table (checkout_id uuid, subscription text, status text, lease uuid, failures integer)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 25 then raise exception 'Invalid limit'; end if;
  return query
  with due as (
    select s.checkout_id as cid from public.billing_subscriptions s
     where s.reconcile_next_at <= p_now and (s.reconcile_lease_until is null or s.reconcile_lease_until <= p_now)
     order by s.reconcile_next_at, s.checkout_id
     limit p_limit for update skip locked
  )
  update public.billing_subscriptions s
     set reconcile_lease = gen_random_uuid(), reconcile_lease_until = p_now + interval '5 minutes'
    from due where s.checkout_id = due.cid
  returning s.checkout_id, s.subscription, s.status, s.reconcile_lease, s.reconcile_failures;
end $$;

-- Records the outcome of one claim; false when the lease is no longer this worker's (it then changes nothing).
-- ok: next look per billing_reconcile_interval. Failure: exponential back-off (15 min, 30 min, ... max 6 h), and never sooner than Stripe's Retry-After.
create or replace function public.billing_reconcile_finish(p_checkout uuid, p_lease uuid, p_ok boolean, p_error text default null,
  p_retry_after_seconds integer default null, p_now timestamptz default now())
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.billing_subscriptions%rowtype; gap interval;
begin
  select * into s from public.billing_subscriptions where checkout_id = p_checkout for update;
  if not found or s.reconcile_lease is distinct from p_lease then return false; end if;
  if p_ok then
    gap := public.billing_reconcile_interval(s, p_now);
    update public.billing_subscriptions set reconcile_lease = null, reconcile_lease_until = null, reconcile_failures = 0, reconcile_error = null,
      reconciled_at = p_now, reconcile_next_at = case when gap is null then 'infinity'::timestamptz else p_now + gap end
      where checkout_id = p_checkout;
  else
    update public.billing_subscriptions set reconcile_lease = null, reconcile_lease_until = null, reconcile_failures = s.reconcile_failures + 1,
      reconcile_error = left(coalesce(p_error, 'failed'), 120),
      reconcile_next_at = p_now + greatest(least(interval '15 minutes' * power(2, least(s.reconcile_failures, 5)), interval '6 hours'),
        make_interval(secs => coalesce(least(p_retry_after_seconds, 21600), 0)))
      where checkout_id = p_checkout;
  end if;
  return true;
end $$;


-- Hands claimed rows back untouched (Stripe asked us to slow down: the rest of the batch is not tried and no failure is counted).
create or replace function public.billing_reconcile_release(p_checkout uuid, p_lease uuid, p_until timestamptz)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.billing_subscriptions set reconcile_lease = null, reconcile_lease_until = null, reconcile_next_at = p_until
    where checkout_id = p_checkout and reconcile_lease = p_lease;
  return found;
end $$;

-- ===== recovery of a Checkout whose webhook never arrived (pending, no subscription row yet)
-- Only checkouts older than 10 minutes and younger than 3 days, at most 12 tries with back-off; leased for 5 minutes.
create or replace function public.billing_recovery_claim(p_limit integer default 5, p_now timestamptz default now())
returns table (id uuid, session_id text, attempts integer)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 10 then raise exception 'Invalid limit'; end if;
  return query
  with due as (
    select c.id as cid from public.billing_checkouts c
     where c.kind = 'subscription' and c.state = 'pending' and c.session_id is not null
       and c.created_at <= p_now - interval '10 minutes' and c.created_at > p_now - interval '3 days'
       and c.recover_attempts < 12
       and (c.recover_next_at is null or c.recover_next_at <= p_now)
       and (c.recover_lease_until is null or c.recover_lease_until <= p_now)
       and not exists (select 1 from public.billing_subscriptions s where s.checkout_id = c.id)
     order by coalesce(c.recover_next_at, c.created_at), c.id
     limit p_limit for update skip locked
  )
  update public.billing_checkouts c set recover_lease_until = p_now + interval '5 minutes', recover_attempts = c.recover_attempts + 1
    from due where c.id = due.cid
  returning c.id, c.session_id, c.recover_attempts;
end $$;

-- done = the checkout needs no more looking (its subscription now exists, or the session expired); otherwise back-off 15 min .. 6 h.
create or replace function public.billing_recovery_finish(p_checkout uuid, p_done boolean, p_retry_after_seconds integer default null, p_now timestamptz default now())
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.billing_checkouts%rowtype;
begin
  select * into c from public.billing_checkouts where id = p_checkout for update;
  if not found or c.kind <> 'subscription' then return false; end if;
  update public.billing_checkouts set recover_lease_until = null,
    recover_next_at = case when p_done then 'infinity'::timestamptz
      else p_now + greatest(least(interval '15 minutes' * power(2, least(c.recover_attempts - 1, 5)), interval '6 hours'),
        make_interval(secs => coalesce(least(p_retry_after_seconds, 21600), 0))) end
    where id = p_checkout;
  return true;
end $$;

-- ===== run log
create or replace function public.billing_cron_record(p_task text, p_phase text, p_stats jsonb default '{}'::jsonb, p_error text default null, p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_phase not in ('start','ok','fail') then raise exception 'Invalid phase'; end if;
  insert into public.billing_cron_runs as r (task) values (p_task) on conflict (task) do nothing;
  if p_phase = 'start' then
    update public.billing_cron_runs set last_started_at = p_now, runs = runs + 1 where task = p_task;
  elsif p_phase = 'ok' then
    update public.billing_cron_runs set last_success_at = p_now, consecutive_failures = 0, last_error = null,
      last_stats = coalesce(p_stats, '{}'::jsonb) where task = p_task;
  else
    update public.billing_cron_runs set last_failure_at = p_now, consecutive_failures = consecutive_failures + 1,
      last_error = left(coalesce(p_error, 'failed'), 150) where task = p_task;
  end if;
end $$;

-- ===== e-mail: put a mail back without burning an attempt (provider quota / rate limit, recipient guard). Only the lease holder can do it.
create or replace function public.plan_notification_defer(p_id uuid, p_lease uuid, p_until timestamptz, p_reason text default null)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.plan_notifications set email_state = 'pending', email_lease = null, email_attempts = greatest(email_attempts - 1, 0),
    email_next_attempt_at = p_until, email_error = left(coalesce(p_reason, 'deferred'), 200)
    where id = p_id and email_state = 'sending' and email_lease = p_lease;
  return found;
end $$;

create or replace function public.order_email_defer(p_order uuid, p_audience text, p_lease uuid, p_until timestamptz)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.order_notifications n set email_lease = null, email_attempts = greatest(n.email_attempts - 1, 0),
    email_first_attempt_at = case when n.email_attempts - 1 <= 0 then null else n.email_first_attempt_at end,
    email_next_attempt_at = p_until, email_error = 'deferred'
    where n.order_id = p_order and n.audience = p_audience and n.email_lease = p_lease and n.email_state in ('pending','retry');
  return found;
end $$;

-- A plan notification claimed for its last attempt whose worker died stays "sending" and is never claimed again (claims need attempts < 5).
-- This moves it to "failed" (visible to monitoring) once its lease is long over. Order e-mails already have this inside claim_order_emails().
create or replace function public.billing_email_sweep(p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer;
begin
  update public.plan_notifications set email_state = 'failed', email_lease = null, email_error = 'lease expired after the last attempt'
    where email_state = 'sending' and email_attempts >= 5 and email_next_attempt_at <= p_now - interval '10 minutes';
  get diagnostics n = row_count;
  return n;
end $$;

-- ===== aggregate health (counts and ages only; never an address, a name, an amount or a payload)
create or replace function public.billing_health_summary(p_now timestamptz default now())
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r jsonb;
begin
  select jsonb_build_object(
    'generated_at', p_now,
    'plan_notifications', jsonb_build_object(
      'pending', (select count(*) from public.plan_notifications where email_state in ('pending','failed') and email_attempts < 5),
      'oldest_pending_seconds', (select extract(epoch from p_now - min(email_next_attempt_at))::bigint from public.plan_notifications
          where email_state in ('pending','failed') and email_attempts < 5 and email_next_attempt_at <= p_now),
      'failed_final', (select count(*) from public.plan_notifications where email_state = 'failed' and email_attempts >= 5),
      'failed_final_24h', (select count(*) from public.plan_notifications where email_state = 'failed' and email_attempts >= 5 and created_at > p_now - interval '1 day'),
      'stuck_sending', (select count(*) from public.plan_notifications where email_state = 'sending' and email_next_attempt_at <= p_now - interval '30 minutes')),
    'order_emails', jsonb_build_object(
      'pending', (select count(*) from public.order_notifications where email_state in ('pending','retry')),
      'oldest_pending_seconds', (select extract(epoch from p_now - min(email_next_attempt_at))::bigint from public.order_notifications
          where email_state in ('pending','retry') and email_next_attempt_at <= p_now),
      'failed', (select count(*) from public.order_notifications where email_state = 'failed'),
      'failed_24h', (select count(*) from public.order_notifications where email_state = 'failed' and email_next_attempt_at > p_now - interval '1 day'),
      'stuck_leases', (select count(*) from public.order_notifications where email_lease is not null and email_next_attempt_at <= p_now - interval '30 minutes')),
    'subscriptions', jsonb_build_object(
      'total', (select count(*) from public.billing_subscriptions),
      'reconcile_due', (select count(*) from public.billing_subscriptions where reconcile_next_at <= p_now),
      'oldest_due_seconds', (select extract(epoch from p_now - min(reconcile_next_at))::bigint from public.billing_subscriptions where reconcile_next_at <= p_now),
      'reconcile_failing', (select count(*) from public.billing_subscriptions where reconcile_failures > 0),
      'max_failures', (select coalesce(max(reconcile_failures), 0) from public.billing_subscriptions),
      'stuck_leases', (select count(*) from public.billing_subscriptions where reconcile_lease is not null and reconcile_lease_until <= p_now - interval '15 minutes'),
      -- the term is over by more than an hour although Stripe never said it ended or renewed it
      'stale', (select count(*) from public.billing_subscriptions where status not in ('canceled','incomplete_expired')
          and current_period_end is not null and current_period_end < p_now - interval '1 hour'),
      -- a state that cannot be: an active subscription with no paid invoice, or rights on the shop that differ from the paid state
      'inconsistent', (select count(*) from public.billing_subscriptions s where
          (s.status = 'active' and s.paid_until is null and s.created_at < p_now - interval '1 hour')
          or exists (select 1 from public.shops sh where sh.stripe_live_subscription_id = s.subscription and s.paid_until > p_now
              and sh.billing_live_plan_id is distinct from s.plan_id))),
    'checkouts', jsonb_build_object(
      'pending_without_subscription', (select count(*) from public.billing_checkouts c where c.kind = 'subscription' and c.state = 'pending'
          and c.created_at <= p_now - interval '1 hour' and c.created_at > p_now - interval '3 days'
          and not exists (select 1 from public.billing_subscriptions s where s.checkout_id = c.id)),
      'recovery_exhausted', (select count(*) from public.billing_checkouts c where c.kind = 'subscription' and c.state = 'pending'
          and c.recover_attempts >= 12 and not exists (select 1 from public.billing_subscriptions s where s.checkout_id = c.id)),
      'paid_orders_without_order', (select count(*) from public.billing_checkouts c where c.kind = 'order_payment' and c.state = 'paid'
          and c.intent is not null and not exists (select 1 from public.orders o where o.stripe_payment_intent_id = c.intent))),
    'cron', coalesce((select jsonb_object_agg(task, jsonb_build_object(
          'last_started_age_s', extract(epoch from p_now - last_started_at)::bigint,
          'last_success_age_s', extract(epoch from p_now - last_success_at)::bigint,
          'last_failure_age_s', extract(epoch from p_now - last_failure_at)::bigint,
          'consecutive_failures', consecutive_failures, 'runs', runs)) from public.billing_cron_runs), '{}'::jsonb)
  ) into r;
  return r;
end $$;

revoke all on function
  public.billing_reconcile_interval(public.billing_subscriptions, timestamptz),
  public.billing_reconcile_claim(integer, timestamptz),
  public.billing_reconcile_finish(uuid, uuid, boolean, text, integer, timestamptz),
  public.billing_reconcile_release(uuid, uuid, timestamptz),
  public.billing_recovery_claim(integer, timestamptz),
  public.billing_recovery_finish(uuid, boolean, integer, timestamptz),
  public.billing_cron_record(text, text, jsonb, text, timestamptz),
  public.plan_notification_defer(uuid, uuid, timestamptz, text),
  public.order_email_defer(uuid, text, uuid, timestamptz),
  public.billing_email_sweep(timestamptz),
  public.billing_health_summary(timestamptz)
  from public, anon, authenticated;
grant execute on function
  public.billing_reconcile_interval(public.billing_subscriptions, timestamptz),
  public.billing_reconcile_claim(integer, timestamptz),
  public.billing_reconcile_finish(uuid, uuid, boolean, text, integer, timestamptz),
  public.billing_reconcile_release(uuid, uuid, timestamptz),
  public.billing_recovery_claim(integer, timestamptz),
  public.billing_recovery_finish(uuid, boolean, integer, timestamptz),
  public.billing_cron_record(text, text, jsonb, text, timestamptz),
  public.plan_notification_defer(uuid, uuid, timestamptz, text),
  public.order_email_defer(uuid, text, uuid, timestamptz),
  public.billing_email_sweep(timestamptz),
  public.billing_health_summary(timestamptz)
  to service_role;

-- post-checks: new objects exist, privileges are service_role only, nothing financial changed
do $$
begin
  if to_regclass('public.billing_cron_runs') is null or to_regprocedure('public.billing_reconcile_claim(integer,timestamptz)') is null
     or to_regprocedure('public.billing_health_summary(timestamptz)') is null then
    raise exception 'Post-check failed: objects missing';
  end if;
  if has_function_privilege('authenticated', 'public.billing_reconcile_claim(integer,timestamptz)', 'EXECUTE')
     or has_function_privilege('anon', 'public.billing_health_summary(timestamptz)', 'EXECUTE')
     or has_table_privilege('authenticated', 'public.billing_cron_runs', 'SELECT') then
    raise exception 'Post-check failed: privileges too wide';
  end if;
  if not has_function_privilege('service_role', 'public.billing_reconcile_claim(integer,timestamptz)', 'EXECUTE') then
    raise exception 'Post-check failed: service_role cannot execute';
  end if;
end $$;
notify pgrst, 'reload schema';
commit;
