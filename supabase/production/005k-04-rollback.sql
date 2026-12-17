-- Rollback of 005k-04: functions removed or restored to their 005k-03 definitions; event and ledger tables archived (data kept). Columns, widened CHECK lists and the outbox delivery columns stay (harmless, additive).
-- Roll back the application FIRST (the previous code does not call any of these functions), then run this. Safe to repeat.
begin;
create schema if not exists rollback_archive_d58;
drop function if exists public.email_event_apply(text, text, text, timestamptz, text, text); drop function if exists public.legal_mail_set_provider_id(uuid, text);
drop function if exists public.legal_mail_apply_delivery(uuid, text, timestamptz); drop function if exists public.email_budget_reserve(text, text, integer, timestamptz, text);
drop function if exists public.email_direct_enqueue(text, text, jsonb, timestamptz); drop function if exists public.email_direct_claim(integer, timestamptz); drop function if exists public.email_direct_finish(uuid, text, text, timestamptz);
drop function if exists public.email_budget_commit(uuid, text); drop function if exists public.email_budget_reconcile(timestamptz); drop function if exists public.email_ledger_apply(uuid, text, timestamptz); drop function if exists public.email_budget_release(uuid);

create or replace function public.seller_verification_status_for(p_reasons text[]) returns text
language sql immutable as $$
  select case when p_reasons && array['stripe_problem', 'entity_type_mismatch', 'no_profile', 'notice_conflict'] then 'needs_review'
              when p_reasons && array['not_declared', 'stripe_not_complete'] then 'awaiting_seller' else 'ready_for_review' end
$$;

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

drop function if exists public.email_budget_status(timestamptz); drop function if exists public.email_budget_used(timestamptz, timestamptz); drop function if exists public.email_budget_share(text);
drop function if exists public.email_state_rank(text); drop function if exists public.email_event_state(text);
do $$ declare sch text; t text; begin
  foreach t in array array['email_provider_events', 'email_budget_ledger', 'email_budget_settings', 'email_direct_queue'] loop
    if to_regclass('public.' || t) is not null then
      sch := 'rollback_archive_d58';
      if to_regclass(sch || '.' || t) is not null then sch := sch || '_' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'); execute format('create schema if not exists %I', sch); end if;
      execute format('alter table public.%I set schema %I', t, sch);
    end if;
  end loop;
end $$;
update public.legal_rules set config = config - 'notice_basis_recommended' where key = 'seller_confirmation';
notify pgrst, 'reload schema';
commit;
