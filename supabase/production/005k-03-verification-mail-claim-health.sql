-- Mission 005J D51.1 + D52 (LOCAL ONLY, NOT applied to Production; every rule and automation stays OFF).
--  D51.1: (a) legal mail claim with a lease + atomic daily budget (concurrent workers no longer send the same row, nor exceed the cap),
--         (b) billing_cron_runs accepts the tasks legal-mail / order-complaints / seller-verification (their run log was silently refused before),
--         (c) legal_health_summary(): read-only counters for the health monitor (legal mail outbox, complaints, verification).
--  D52  : seller verification cases (30-day confirmation window counted from the official notification, reminders, hybrid Stripe + administrative review, queue with reasons,
--         status and history). NOTHING here changes a shop, a listing, a plan or a payment right: an overdue case is only FLAGGED for an administrator.
--         The legal status is never derived from Stripe's entity type; automatic confirmation does not exist in SQL (a human confirms, through seller_set_verification).
-- Reversible: 005k-03-rollback.sql (tables moved to rollback_archive_d52, data kept).
begin;
do $$
begin
  if current_setting('printingbg.supabase_project_ref', true) = 'gyzjiwuaczfjrkztwjzm'
     and coalesce(current_setting('printingbg.allow_production', true), '') <> 'yes' then
    raise exception 'Not approved for Production';
  end if;
  if to_regclass('public.order_complaint_events') is null or to_regclass('public.seller_profiles') is null or to_regprocedure('public.seller_set_verification(uuid,text,text,uuid,text)') is null
     or to_regclass('public.billing_cron_runs') is null then
    raise exception 'Missing 005k-02 / 005j / 005i prerequisites';
  end if;
end $$;

-- ===== D51.1 (b): run log + outbox kinds
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'public.billing_cron_runs'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%task%' loop
    execute format('alter table public.billing_cron_runs drop constraint %I', c.conname);
  end loop;
  alter table public.billing_cron_runs add constraint billing_cron_runs_task_check check (task in
    ('reconcile', 'recover', 'limits', 'notify', 'paid-email', 'health', 'webhook', 'legal-mail', 'order-complaints', 'seller-verification'));
end $$;
alter table public.legal_mail_outbox drop constraint if exists legal_mail_outbox_kind_check;
alter table public.legal_mail_outbox add constraint legal_mail_outbox_kind_check check (kind in
  ('withdrawal_buyer', 'withdrawal_seller', 'safety_reporter', 'safety_seller', 'terms_notice', 'restriction_notice', 'complaint_response', 'connect_closed', 'order_complaint', 'seller_verification'));

-- ===== D51.1 (a): claim with a lease. The advisory lock makes "count sent + count in flight + claim" one step, so N concurrent workers share ONE budget.
alter table public.legal_mail_outbox add column if not exists claimed_until timestamptz;
-- Mails other workers already sent today from the same Resend account (invoice e-mails, plan notices). Tables that do not exist yet count as 0. Direct order/status mails are not
-- recorded anywhere, which is why the total ceiling (default 80 of 100) leaves a margin.
create or replace function public.mail_other_sent_today() returns integer
language plpgsql stable security definer set search_path = public as $$
declare n integer := 0; k integer; d timestamptz := date_trunc('day', now() at time zone 'utc') at time zone 'utc';
begin
  if to_regclass('public.billing_document_emails') is not null then execute 'select count(*) from public.billing_document_emails where state = ''sent'' and sent_at >= $1' into k using d; n := n + k; end if;
  if to_regclass('public.plan_notifications') is not null then execute 'select count(*) from public.plan_notifications where email_sent_at >= $1' into k using d; n := n + k; end if;
  return n;
end $$;
create or replace function public.legal_mail_claim(p_limit integer, p_cap integer, p_total_cap integer default 80) returns table(id uuid, to_email text, subject text, body text, attempts integer)
language plpgsql security definer set search_path = public as $$
declare sent_today integer; inflight integer; budget integer;
begin
  perform pg_advisory_xact_lock(hashtext('legal_mail_claim'));
  select count(*) into sent_today from public.legal_mail_outbox o where o.state = 'sent' and o.sent_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  select count(*) into inflight from public.legal_mail_outbox o where o.state = 'pending' and o.claimed_until > now();
  budget := least(greatest(p_limit, 0), p_cap - sent_today - inflight, p_total_cap - sent_today - inflight - public.mail_other_sent_today());
  if budget <= 0 then return; end if;
  return query update public.legal_mail_outbox o set claimed_until = now() + interval '5 minutes'
    where o.id in (select x.id from public.legal_mail_outbox x where x.state = 'pending' and (x.hold_until is null or x.hold_until < now()) and (x.claimed_until is null or x.claimed_until < now())
                   order by x.created_at, x.id limit budget for update skip locked)
    returning o.id, o.to_email, o.subject, o.body, o.attempts;
end $$;

-- Provider delivery confirmation (a future Resend webhook calls this; nothing in the app does yet). 'delivered' therefore stays unreachable until that webhook exists.
alter table public.legal_mail_outbox add column if not exists delivered_at timestamptz;
create or replace function public.legal_mail_mark_delivery(p_dedupe text, p_delivered boolean) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if p_delivered then update public.legal_mail_outbox set delivered_at = now() where dedupe_key = p_dedupe and state = 'sent' and delivered_at is null;
  else update public.legal_mail_outbox set state = 'failed', delivered_at = null where dedupe_key = p_dedupe and state in ('pending', 'sent'); end if;
  return found;
end $$;

-- ===== D52: verification cases
create table if not exists public.seller_verification_cases (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  status text not null default 'awaiting_seller' check (status in ('awaiting_seller', 'needs_review', 'ready_for_review', 'confirmed', 'closed')),
  reasons text[] not null default '{}',
  -- The 30-day clock starts only when the notice counts as given (rule config notice_basis: 'sent' by default | 'delivered' | 'queued'); until then both stay null.
  window_days integer not null default 30 check (window_days between 1 and 365),
  notice_event_id uuid,
  notice_state text not null default 'pending_notice' check (notice_state in ('pending_notice', 'queued', 'sent', 'delivered', 'failed')),
  notified_at timestamptz,
  deadline_at timestamptz,
  reminders_sent integer[] not null default '{}',
  overdue_at timestamptz,
  decided_by uuid,
  decided_at timestamptz,
  decision_note text check (length(decision_note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((notified_at is null and deadline_at is null) or (notified_at is not null and deadline_at > notified_at))
);
create unique index if not exists seller_verification_one_open on public.seller_verification_cases(shop_id) where status in ('awaiting_seller', 'needs_review', 'ready_for_review');
create index if not exists seller_verification_queue on public.seller_verification_cases(status, deadline_at);
create table if not exists public.seller_verification_events (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.seller_verification_cases(id),
  actor_id uuid,
  actor_role text not null check (actor_role in ('admin', 'system')),
  action text not null check (action in ('notified', 'reminded', 'evaluated', 'overdue', 'confirmed', 'info_requested', 'closed', 'clock_started', 'notice_failed')),
  note text check (length(note) <= 1000),
  visible_to_seller boolean not null default false,
  notified_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists seller_verification_events_c on public.seller_verification_events(case_id, created_at);
create index if not exists seller_verification_events_unnotified on public.seller_verification_events(created_at) where notified_at is null;
alter table public.seller_verification_cases enable row level security;
alter table public.seller_verification_events enable row level security;
drop policy if exists "seller_verification_cases owner read" on public.seller_verification_cases;
create policy "seller_verification_cases owner read" on public.seller_verification_cases for select to authenticated using (public.is_shop_owner(shop_id));
drop policy if exists "seller_verification_events owner read" on public.seller_verification_events;
create policy "seller_verification_events owner read" on public.seller_verification_events for select to authenticated using (visible_to_seller and exists (
  select 1 from public.seller_verification_cases c where c.id = case_id and public.is_shop_owner(c.shop_id)));
revoke all on public.seller_verification_cases, public.seller_verification_events from anon, authenticated;
grant select on public.seller_verification_cases, public.seller_verification_events to authenticated;
grant select on public.seller_verification_cases, public.seller_verification_events to service_role;

create or replace function public.seller_verification_log(p_case uuid, p_actor uuid, p_role text, p_action text, p_note text) returns uuid
language plpgsql security definer set search_path = public as $$
declare e uuid; quiet boolean := p_action in ('evaluated', 'clock_started', 'notice_failed');
begin
  insert into public.seller_verification_events(case_id, actor_id, actor_role, action, note, visible_to_seller, notified_at)
    values (p_case, p_actor, case when p_role = 'system' then 'system' else 'admin' end, p_action, left(p_note, 1000), p_action in ('notified', 'reminded', 'overdue', 'confirmed', 'info_requested', 'clock_started'), case when quiet then now() end) returning id into e;
  perform public.audit_record(p_actor, p_role, 'seller_verification.' || p_action, 'seller_verification', p_case::text, 'ok', jsonb_build_object('event', e));
  return e;
end $$;

-- Reasons come from what the shop DECLARED and what Stripe's synced state says. entity_type only raises a review flag (seller_stripe_sync); it never sets a legal status.
create or replace function public.seller_verification_reasons(p_shop uuid) returns text[]
language plpgsql stable security definer set search_path = public as $$
declare sp public.seller_profiles; r text[] := '{}';
begin
  select * into sp from public.seller_profiles where shop_id = p_shop;
  if not found then return array['no_profile']; end if;
  if sp.seller_type = 'unset' then r := r || 'not_declared'::text; end if;
  if sp.stripe_state in ('closed', 'config_error', 'disabled') then r := r || 'stripe_problem'::text;
  elsif sp.stripe_state <> 'enabled' then r := r || 'stripe_not_complete'::text; end if;
  if sp.stripe_type_review then r := r || 'entity_type_mismatch'::text; end if;
  return r;
end $$;
create or replace function public.seller_verification_status_for(p_reasons text[]) returns text
language sql immutable as $$
  select case when p_reasons && array['stripe_problem', 'entity_type_mismatch', 'no_profile'] then 'needs_review'
              when p_reasons && array['not_declared', 'stripe_not_complete'] then 'awaiting_seller' else 'ready_for_review' end
$$;

create or replace function public.seller_verification_start(p_shop uuid, p_actor uuid, p_role text, p_window_days integer default 30) returns uuid
language plpgsql security definer set search_path = public as $$
declare i uuid; r text[]; vs text;
begin
  if p_window_days is null or p_window_days < 1 or p_window_days > 365 then raise exception 'invalid_window'; end if;
  select verification_status into vs from public.seller_profiles where shop_id = p_shop;
  if not found then raise exception 'not_found'; end if;
  if vs = 'confirmed' then return null; end if;
  select id into i from public.seller_verification_cases where shop_id = p_shop and status in ('awaiting_seller', 'needs_review', 'ready_for_review');
  if found then return i; end if;
  r := public.seller_verification_reasons(p_shop);
  insert into public.seller_verification_cases(shop_id, status, reasons, window_days)
    values (p_shop, public.seller_verification_status_for(r), r, p_window_days) returning id into i;
  update public.seller_verification_cases set notice_event_id = public.seller_verification_log(i, p_actor, p_role, 'notified', 'Срок: ' || p_window_days || ' дни от получаване на известието') where id = i;
  return i;
end $$;

create or replace function public.seller_verification_start_batch(p_actor uuid, p_role text, p_window_days integer, p_limit integer) returns integer
language plpgsql security definer set search_path = public as $$
declare s record; n integer := 0;
begin
  for s in select sp.shop_id from public.seller_profiles sp where sp.verification_status <> 'confirmed'
             and not exists (select 1 from public.seller_verification_cases c where c.shop_id = sp.shop_id and c.status in ('awaiting_seller', 'needs_review', 'ready_for_review'))
             and not exists (select 1 from public.seller_verification_cases c where c.shop_id = sp.shop_id and c.status = 'confirmed')
             order by sp.shop_id limit greatest(1, least(p_limit, 200)) loop
    if public.seller_verification_start(s.shop_id, p_actor, p_role, p_window_days) is not null then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- Re-evaluates the open cases from the synced facts, sends the reminders (each threshold once) and FLAGS the overdue ones. It changes no shop, listing, plan or payment right.
create or replace function public.seller_verification_sweep(p_now timestamptz default now(), p_reminder_days integer[] default array[15, 7, 1], p_basis text default 'sent') returns jsonb
language plpgsql security definer set search_path = public as $$
declare c record; r text[]; st text; ch integer := 0; rem integer := 0; od integer := 0; due integer[]; d integer; vs text; ob record; ns text; at timestamptz; ev_flushed boolean; started integer := 0;
begin
  for c in select * from public.seller_verification_cases where status in ('awaiting_seller', 'needs_review', 'ready_for_review') order by deadline_at nulls last, id for update loop
    select verification_status into vs from public.seller_profiles where shop_id = c.shop_id;
    if vs = 'confirmed' then
      update public.seller_verification_cases set status = 'confirmed', decided_at = p_now, decision_note = 'Потвърден извън процедурата', updated_at = p_now where id = c.id;
      perform public.seller_verification_log(c.id, null, 'system', 'confirmed', 'Статутът вече е потвърден'); continue;
    end if;
    -- notice state from the outbox: queued -> sent -> delivered, or failed (also when there was no address to queue to)
    if c.notice_event_id is not null then
      select (e.notified_at is not null) into ev_flushed from public.seller_verification_events e where e.id = c.notice_event_id;
      select o.state, o.sent_at, o.delivered_at into ob from public.legal_mail_outbox o where o.dedupe_key = 'svev:' || c.notice_event_id::text;
      ns := case when not found then (case when ev_flushed then 'failed' else 'pending_notice' end)
                 when ob.delivered_at is not null then 'delivered' when ob.state = 'sent' then 'sent' when ob.state = 'failed' then 'failed' else 'queued' end;
      if ns is distinct from c.notice_state then
        update public.seller_verification_cases set notice_state = ns, updated_at = p_now where id = c.id; c.notice_state := ns; ch := ch + 1;
        if ns = 'failed' then perform public.seller_verification_log(c.id, null, 'system', 'notice_failed', 'Известието не е доставено; срокът не тече'); end if;
      end if;
      if c.notified_at is null and ((p_basis = 'queued' and ns in ('queued', 'sent', 'delivered')) or (p_basis = 'sent' and ns in ('sent', 'delivered')) or (p_basis = 'delivered' and ns = 'delivered')) then
        at := coalesce(case when ns = 'delivered' then ob.delivered_at end, ob.sent_at, p_now);
        update public.seller_verification_cases set notified_at = at, deadline_at = at + make_interval(days => c.window_days), updated_at = p_now where id = c.id returning notified_at, deadline_at into c.notified_at, c.deadline_at;
        perform public.seller_verification_log(c.id, null, 'system', 'clock_started', 'Срокът тече от ' || to_char(at, 'YYYY-MM-DD HH24:MI') || ' (' || ns || ')'); started := started + 1;
      end if;
    end if;
    r := public.seller_verification_reasons(c.shop_id); st := public.seller_verification_status_for(r);
    if c.notice_state = 'failed' then r := r || 'notice_failed'::text; end if;
    if c.deadline_at is not null and p_now >= c.deadline_at then r := r || 'deadline_passed'::text; end if;
    if r is distinct from c.reasons or st is distinct from c.status then
      update public.seller_verification_cases set reasons = r, status = st, updated_at = p_now where id = c.id; ch := ch + 1;
      perform public.seller_verification_log(c.id, null, 'system', 'evaluated', array_to_string(r, ',') || ' -> ' || st);
    end if;
    if st = 'awaiting_seller' and c.deadline_at is not null and p_now < c.deadline_at then
      select array_agg(x order by x) into due from unnest(p_reminder_days) x where p_now >= c.deadline_at - make_interval(days => x) and not (x = any (c.reminders_sent));
      if due is not null then
        d := due[1];
        update public.seller_verification_cases set reminders_sent = reminders_sent || due, updated_at = p_now where id = c.id;
        perform public.seller_verification_log(c.id, null, 'system', 'reminded', 'Остават до ' || d || ' дни'); rem := rem + 1;
      end if;
    end if;
    if c.deadline_at is not null and p_now >= c.deadline_at and c.overdue_at is null then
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
  if p_decision not in ('confirm', 'request_info', 'close', 'resend_notice') then raise exception 'invalid_decision'; end if;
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
    if c.notice_state <> 'failed' then raise exception 'notice_not_failed'; end if;
    update public.seller_verification_cases set notice_event_id = public.seller_verification_log(p_case, p_actor, 'admin', 'notified', 'Повторно известие: ' || left(p_note, 900)), notice_state = 'pending_notice', updated_at = now() where id = p_case;
  elsif p_decision = 'request_info' then
    update public.seller_verification_cases set status = 'awaiting_seller', decided_by = p_actor, decided_at = now(), decision_note = left(p_note, 1000), updated_at = now() where id = p_case;
    perform public.seller_verification_log(p_case, p_actor, 'admin', 'info_requested', p_note);
  else
    update public.seller_verification_cases set status = 'closed', decided_by = p_actor, decided_at = now(), decision_note = left(p_note, 1000), updated_at = now() where id = p_case;
    perform public.seller_verification_log(p_case, p_actor, 'admin', 'closed', p_note);
  end if;
  return true;
end $$;

create or replace function public.seller_verification_pending_notices(p_limit integer default 20) returns table(
  event_id uuid, case_id uuid, action text, note text, shop_id uuid, deadline_at timestamptz, owner_email text)
language sql stable security definer set search_path = public as $$
  select e.id, e.case_id, e.action, e.note, c.shop_id, c.deadline_at, (select u.email::text from public.shops s join auth.users u on u.id = s.owner_id where s.id = c.shop_id)
  from public.seller_verification_events e join public.seller_verification_cases c on c.id = e.case_id
  where e.notified_at is null order by e.created_at, e.id limit greatest(1, least(p_limit, 100))
$$;
create or replace function public.seller_verification_mark_notified(p_event uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin update public.seller_verification_events set notified_at = now() where id = p_event and notified_at is null; return found; end $$;

-- ===== D51.1 (c): counters for the health monitor (counts and ages only; no addresses, names or text)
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
    'complaints', jsonb_build_object(
      'escalated_waiting', (select count(*) from public.order_complaints where status = 'escalated'),
      'escalated_over_72h', (select count(*) from public.order_complaints where status = 'escalated' and escalated_at <= p_now - interval '72 hours'),
      'unnotified_events', (select count(*) from public.order_complaint_events where notified_at is null and created_at <= p_now - interval '30 minutes')),
    'verification', jsonb_build_object(
      'open', (select count(*) from public.seller_verification_cases where status in ('awaiting_seller', 'needs_review', 'ready_for_review')),
      'overdue', (select count(*) from public.seller_verification_cases where status in ('awaiting_seller', 'needs_review', 'ready_for_review') and overdue_at is not null),
      'review_waiting_over_7d', (select count(*) from public.seller_verification_cases where status in ('needs_review', 'ready_for_review') and updated_at <= p_now - interval '7 days'),
      'notice_failed', (select count(*) from public.seller_verification_cases where status in ('awaiting_seller', 'needs_review', 'ready_for_review') and notice_state = 'failed'),
      'unnotified_events', (select count(*) from public.seller_verification_events where notified_at is null and created_at <= p_now - interval '30 minutes')))
$$;

revoke execute on function public.legal_mail_claim(integer, integer, integer), public.mail_other_sent_today(), public.seller_verification_log(uuid, uuid, text, text, text), public.seller_verification_reasons(uuid), public.seller_verification_status_for(text[]),
  public.seller_verification_start(uuid, uuid, text, integer), public.seller_verification_start_batch(uuid, text, integer, integer), public.seller_verification_sweep(timestamptz, integer[], text),
  public.seller_verification_decide(uuid, uuid, text, text, text), public.seller_verification_pending_notices(integer), public.seller_verification_mark_notified(uuid), public.legal_mail_mark_delivery(text, boolean), public.mail_other_sent_today(), public.legal_health_summary(timestamptz)
  from public, anon, authenticated;
grant execute on function public.legal_mail_claim(integer, integer, integer), public.mail_other_sent_today(), public.seller_verification_log(uuid, uuid, text, text, text), public.seller_verification_reasons(uuid), public.seller_verification_status_for(text[]),
  public.seller_verification_start(uuid, uuid, text, integer), public.seller_verification_start_batch(uuid, text, integer, integer), public.seller_verification_sweep(timestamptz, integer[], text),
  public.seller_verification_decide(uuid, uuid, text, text, text), public.seller_verification_pending_notices(integer), public.seller_verification_mark_notified(uuid), public.legal_mail_mark_delivery(text, boolean), public.mail_other_sent_today(), public.legal_health_summary(timestamptz)
  to service_role;
update public.legal_rules set config = config || '{"reminder_days": [15, 7, 1], "notice_basis": "sent"}'::jsonb where key = 'seller_confirmation';
notify pgrst, 'reload schema';
commit;
