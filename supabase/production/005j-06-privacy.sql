-- Mission 005J Phase 5: GDPR and privacy. G3 export, G4 guarded erasure/anonymisation, G5 retention (OFF), G7 request register, G8 incident register,
-- G13 buyer-data minimisation. LOCAL/SANDBOX ONLY: NOT applied to Production. Requires 005j-00, 005j-01, 005j-05.
-- Periods (response time, retention, incident notice hours) are CONFIGURABLE and UNCONFIRMED placeholders. Nothing irreversible runs on its own:
-- erasure needs a verified request, an empty blocker list, a super_admin and a typed confirmation; retention cleanup is OFF and dry-run first.
begin;
do $$
begin
  if current_setting('printingbg.supabase_project_ref', true) = 'gyzjiwuaczfjrkztwjzm'
     and coalesce(current_setting('printingbg.allow_production', true), '') <> 'yes' then
    raise exception 'Phase 5 is not approved for Production';
  end if;
  if to_regclass('public.legal_mail_outbox') is null or to_regprocedure('public.audit_record(uuid,text,text,text,text,text,jsonb)') is null
     or to_regprocedure('public.append_only()') is null then raise exception 'Missing prerequisites 005j-00 / 005j-05'; end if;
end $$;

insert into public.legal_rules(key, enabled, config, description) values
  ('privacy_requests', false, '{"response_days":30}', 'Automated GDPR request flow (access, portability, erasure ...). Response period is an unconfirmed placeholder.'),
  ('marketing_consent', false, '{}', 'Marketing broadcasts go only to people with an explicit current marketing_email consent and carry a one-click unsubscribe link.'),
  ('data_retention', false, '{"auto_apply":false,"authority_notice_hours":72}', 'Retention cleanup master switch. auto_apply=false means reports only (dry run).')
on conflict (key) do nothing;

-- ===== G7 request register
create table if not exists public.privacy_requests (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('access', 'portability', 'rectification', 'erasure', 'restriction', 'objection', 'withdrawal')),
  status text not null default 'received' check (status in ('received', 'in_progress', 'extended', 'completed', 'rejected')),
  note text check (note is null or char_length(note) <= 1000),
  decision text check (decision is null or char_length(decision) <= 1000),
  identity_verified_at timestamptz, identity_verified_by uuid,
  due_at timestamptz not null, extended_until timestamptz, extension_reason text,
  created_at timestamptz not null default now(), closed_at timestamptz
);
create index if not exists privacy_requests_subject_idx on public.privacy_requests(subject_id, created_at desc);
alter table public.privacy_requests enable row level security;
drop policy if exists "privacy_requests own read" on public.privacy_requests;
create policy "privacy_requests own read" on public.privacy_requests for select to authenticated using (subject_id = auth.uid());
revoke all on public.privacy_requests from anon, authenticated; grant select on public.privacy_requests to authenticated;
grant select, insert, update on public.privacy_requests to service_role;

create or replace function public.privacy_request_submit(p_user uuid, p_kind text, p_note text, p_days integer) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from public.privacy_requests where subject_id = p_user and kind = p_kind and status in ('received', 'in_progress', 'extended');
  if found then return v_id; end if;
  if (select count(*) from public.privacy_requests where subject_id = p_user and created_at > now() - interval '1 day') >= 3 then raise exception 'rate_limited'; end if;
  insert into public.privacy_requests(subject_id, kind, note, due_at) values (p_user, p_kind, left(p_note, 1000), now() + make_interval(days => greatest(1, coalesce(p_days, 30))))
    returning id into v_id;
  perform public.audit_record(p_user, 'user', 'privacy.request', 'privacy_request', v_id::text, 'ok', jsonb_build_object('kind', p_kind));
  return v_id;
end $$;

-- staff update: closing needs a reason, one extension needs a reason, identity is verified explicitly, closed requests are final
create or replace function public.privacy_request_update(p_id uuid, p_status text, p_decision text, p_verify boolean, p_extend_days integer, p_actor uuid, p_role text)
returns text language plpgsql security definer set search_path = public as $$
declare r public.privacy_requests;
begin
  select * into r from public.privacy_requests where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if r.status in ('completed', 'rejected') then raise exception 'request_closed'; end if;
  if p_verify then update public.privacy_requests set identity_verified_at = now(), identity_verified_by = p_actor where id = p_id; end if;
  if coalesce(p_extend_days, 0) > 0 then
    if r.extended_until is not null then raise exception 'already_extended'; end if;
    if char_length(coalesce(p_decision, '')) < 10 then raise exception 'decision_required'; end if;
    update public.privacy_requests set extended_until = due_at + make_interval(days => p_extend_days), extension_reason = left(p_decision, 1000), status = 'extended' where id = p_id;
  elsif p_status in ('completed', 'rejected') then
    if char_length(coalesce(p_decision, '')) < 10 then raise exception 'decision_required'; end if;
    update public.privacy_requests set status = p_status, decision = left(p_decision, 1000), closed_at = now(), note = null where id = p_id;
  elsif p_status = 'in_progress' then update public.privacy_requests set status = 'in_progress' where id = p_id and status <> 'extended';
  end if;
  perform public.audit_record(p_actor, p_role, 'privacy.request.update', 'privacy_request', p_id::text, 'ok',
    jsonb_build_object('kind', r.kind, 'status', coalesce(p_status, r.status), 'verified', p_verify));
  return (select status from public.privacy_requests where id = p_id);
end $$;

-- ===== G3 export: only the person's own data; other people's data and internal/financial platform fields are excluded
create or replace function public.privacy_export(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_shops uuid[];
begin
  select coalesce(array_agg(id), '{}') into v_shops from public.shops where owner_id = p_user;
  return jsonb_build_object(
    'exported_at', now(),
    'profile', (select to_jsonb(p) from (select id, email, full_name, phone, city, created_at from public.profiles where id = p_user) p),
    'addresses', coalesce((select jsonb_agg(to_jsonb(a)) from (select label, full_name, phone, street, city, postal_code, country from public.addresses where user_id = p_user) a), '[]'),
    'shops', coalesce((select jsonb_agg(to_jsonb(s)) from (select id, name, description, city, phone, website, company_name, eik, vat_number, company_address, created_at from public.shops where owner_id = p_user) s), '[]'),
    'shop_private', coalesce((select jsonb_agg(to_jsonb(s)) from (select legal_name, legal_address, tin, contact_email from public.shop_private where shop_id = any (v_shops)) s), '[]'),
    'listings', coalesce((select jsonb_agg(to_jsonb(l)) from (select id, title, description, price, currency, city, created_at from public.listings where shop_id = any (v_shops)) l), '[]'),
    'orders_as_buyer', coalesce((select jsonb_agg(to_jsonb(o)) from (select id, listing_title, quantity, total_amount, payment_method, shipping_address, buyer_phone, notes, status, created_at from public.orders where buyer_id = p_user) o), '[]'),
    'orders_as_seller', coalesce((select jsonb_agg(to_jsonb(o)) from (select id, listing_title, quantity, total_amount, status, created_at from public.orders where shop_id = any (v_shops)) o), '[]'),
    'messages_sent', coalesce((select jsonb_agg(to_jsonb(m)) from (select conversation_id, content, created_at from public.messages where sender_id = p_user) m), '[]'),
    'reviews_written', coalesce((select jsonb_agg(to_jsonb(r)) from (select listing_id, rating, comment, created_at from public.reviews where reviewer_id = p_user) r), '[]'),
    'requests', coalesce((select jsonb_agg(to_jsonb(r)) from (select title, description, city, budget_min, budget_max, created_at from public.requests where buyer_id = p_user) r), '[]'),
    'favorites', coalesce((select jsonb_agg(listing_id) from public.favorites where user_id = p_user), '[]'),
    'consents', coalesce((select jsonb_agg(to_jsonb(c)) from (select purpose, decision, text_version, source, created_at from public.consent_records where subject_id = p_user order by id) c), '[]'),
    'privacy_requests', coalesce((select jsonb_agg(to_jsonb(q)) from (select kind, status, created_at, closed_at from public.privacy_requests where subject_id = p_user) q), '[]')
  );
end $$;

-- ===== G4 guarded erasure. The check is read-only; the executor refuses while any blocker exists.
create or replace function public.privacy_erasure_check(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_shops uuid[]; b jsonb := '[]'; n integer;
begin
  select coalesce(array_agg(id), '{}') into v_shops from public.shops where owner_id = p_user;
  select count(*) into n from public.orders where buyer_id = p_user and status::text not in ('completed', 'cancelled');
  if n > 0 then b := b || jsonb_build_object('code', 'open_orders_as_buyer', 'count', n); end if;
  select count(*) into n from public.orders where shop_id = any (v_shops) and status::text not in ('completed', 'cancelled');
  if n > 0 then b := b || jsonb_build_object('code', 'open_orders_as_seller', 'count', n); end if;
  select count(*) into n from public.shops where id = any (v_shops) and (stripe_subscription_id is not null or stripe_live_subscription_id is not null);
  select n + count(*) into n from public.billing_subscriptions where user_id = p_user and status in ('active', 'trialing', 'past_due', 'unpaid') and ended_at is null;
  if n > 0 then b := b || jsonb_build_object('code', 'active_subscription', 'count', n); end if;
  select count(*) into n from public.shops where id = any (v_shops) and stripe_connect_account_id is not null;
  if n > 0 then b := b || jsonb_build_object('code', 'connect_account_open', 'count', n); end if;
  select count(*) into n from public.commission_entries where shop_id = any (v_shops) and document_id is null;
  if n > 0 then b := b || jsonb_build_object('code', 'uninvoiced_commission', 'count', n); end if;
  select count(*) into n from public.billing_documents where shop_id = any (v_shops) and number is null;
  if n > 0 then b := b || jsonb_build_object('code', 'draft_invoice', 'count', n); end if;
  select count(*) into n from public.commission_charges where shop_id = any (v_shops) and reconcile_needed;
  if n > 0 then b := b || jsonb_build_object('code', 'ledger_reconcile_pending', 'count', n); end if;
  select count(*) into n from public.safety_reports r join public.listings l on l.id = r.listing_id where l.shop_id = any (v_shops) and r.status in ('new', 'in_review');
  select n + count(*) into n from public.seller_complaints where shop_id = any (v_shops) and status <> 'answered';
  if n > 0 then b := b || jsonb_build_object('code', 'open_safety_or_complaint', 'count', n); end if;
  return jsonb_build_object('blockers', b, 'can_erase', jsonb_array_length(b) = 0,
    'retained', jsonb_build_array('orders (financial record)', 'billing documents and ledger', 'consent register', 'audit log'));
end $$;

create or replace function public.privacy_erase(p_user uuid, p_request uuid, p_confirm text, p_actor uuid, p_role text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.privacy_requests; chk jsonb; v_shops uuid[]; c jsonb := '{}'; n integer; v_anon text;
begin
  select * into r from public.privacy_requests where id = p_request for update;
  if not found or r.subject_id is distinct from p_user or r.kind <> 'erasure' then raise exception 'not_found'; end if;
  if r.status in ('completed', 'rejected') then raise exception 'request_closed'; end if;
  if r.identity_verified_at is null then raise exception 'identity_not_verified'; end if;
  if p_confirm is distinct from 'ERASE:' || left(p_user::text, 8) then raise exception 'confirmation_required'; end if;
  chk := public.privacy_erasure_check(p_user);
  if not (chk->>'can_erase')::boolean then raise exception 'erasure_blocked'; end if;
  select coalesce(array_agg(id), '{}') into v_shops from public.shops where owner_id = p_user;
  v_anon := 'erased-' || left(p_user::text, 8) || '@deleted.invalid';

  delete from public.addresses where user_id = p_user; get diagnostics n = row_count; c := c || jsonb_build_object('addresses', n);
  delete from public.favorites where user_id = p_user;
  delete from public.requests where buyer_id = p_user; get diagnostics n = row_count; c := c || jsonb_build_object('requests', n);
  update public.messages set content = '[изтрито]' where sender_id = p_user; get diagnostics n = row_count; c := c || jsonb_build_object('messages', n);
  update public.conversations set last_message = '[изтрито]' where buyer_id = p_user;
  update public.orders set shipping_address = null, buyer_phone = null, notes = null where buyer_id = p_user; get diagnostics n = row_count; c := c || jsonb_build_object('orders_redacted', n);
  delete from public.plan_notifications where user_id = p_user;
  delete from public.order_notifications where recipient_id = p_user;
  delete from public.shop_private where shop_id = any (v_shops);
  update public.listings set is_active = false, hidden_reason = 'account_erased', hidden_at = now() where shop_id = any (v_shops); get diagnostics n = row_count; c := c || jsonb_build_object('listings_hidden', n);
  update public.shops set name = 'Изтрит магазин', slug = 'deleted-' || left(id::text, 8), description = null, logo_url = null, banner_url = null, city = null, phone = null,
    website = null, company_name = null, eik = null, vat_number = null, company_address = null, is_active = false where id = any (v_shops);
  update public.profiles set email = v_anon, full_name = 'Изтрит потребител', phone = null, city = null, avatar_url = null, is_deactivated = true, deactivated_at = now() where id = p_user;

  update public.privacy_requests set status = 'completed', closed_at = now(), note = null,
    decision = 'Анонимизиран акаунт; запазени само финансови записи, регистър на съгласията и одит.' where id = p_request;
  perform public.audit_record(p_actor, p_role, 'privacy.erase', 'user', p_user::text, 'ok', c || jsonb_build_object('request', p_request::text));
  return c || jsonb_build_object('anonymised_email', v_anon);
end $$;

-- ===== G8 incident register (internal; free text must not contain personal data)
create table if not exists public.security_incidents (
  id uuid primary key default gen_random_uuid(),
  detected_at timestamptz not null default now(), occurred_at timestamptz,
  title text not null check (char_length(title) between 5 and 200),
  description text not null check (char_length(description) between 10 and 4000),
  data_categories text[] not null default '{}', subjects_estimate integer check (subjects_estimate is null or subjects_estimate >= 0),
  risk text not null default 'unknown' check (risk in ('unknown', 'low', 'medium', 'high')),
  status text not null default 'open' check (status in ('open', 'contained', 'assessing', 'notified', 'closed')),
  measures text check (measures is null or char_length(measures) <= 4000),
  authority_deadline timestamptz not null,
  authority_notified_at timestamptz, subjects_notified_at timestamptz, closed_at timestamptz,
  created_by uuid, created_at timestamptz not null default now()
);
create table if not exists public.security_incident_events (
  id bigserial primary key, incident_id uuid not null references public.security_incidents(id) on delete cascade,
  at timestamptz not null default now(), actor_id uuid, kind text not null, note text check (note is null or char_length(note) <= 1000)
);
drop trigger if exists security_incident_events_append_only on public.security_incident_events;
create trigger security_incident_events_append_only before update or delete on public.security_incident_events for each row execute function public.append_only();
alter table public.security_incidents enable row level security; alter table public.security_incident_events enable row level security;
revoke all on public.security_incidents, public.security_incident_events from anon, authenticated;
grant select, insert, update on public.security_incidents to service_role; grant select, insert on public.security_incident_events to service_role;
grant usage, select on sequence public.security_incident_events_id_seq to service_role;

-- the notice period is configuration (placeholder 72 h, UNCONFIRMED); it only sets a visible deadline, nothing is sent
create or replace function public.incident_open(p_title text, p_description text, p_categories text[], p_subjects integer, p_risk text, p_occurred timestamptz,
  p_hours integer, p_actor uuid, p_role text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  insert into public.security_incidents(title, description, data_categories, subjects_estimate, risk, occurred_at, authority_deadline, created_by)
    values (p_title, p_description, coalesce(p_categories, '{}'), p_subjects, coalesce(p_risk, 'unknown'), p_occurred, now() + make_interval(hours => greatest(1, coalesce(p_hours, 72))), p_actor)
    returning id into v_id;
  insert into public.security_incident_events(incident_id, actor_id, kind, note) values (v_id, p_actor, 'opened', null);
  perform public.audit_record(p_actor, p_role, 'incident.open', 'incident', v_id::text, 'ok', jsonb_build_object('risk', coalesce(p_risk, 'unknown')));
  return v_id;
end $$;

create or replace function public.incident_update(p_id uuid, p_status text, p_risk text, p_measures text, p_authority_notified boolean, p_subjects_notified boolean,
  p_note text, p_actor uuid, p_role text) returns text
language plpgsql security definer set search_path = public as $$
declare i public.security_incidents;
begin
  select * into i from public.security_incidents where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if i.status = 'closed' then raise exception 'incident_closed'; end if;
  if p_status = 'closed' and (char_length(coalesce(p_measures, i.measures, '')) < 10) then raise exception 'measures_required'; end if;
  update public.security_incidents set status = coalesce(p_status, status), risk = coalesce(p_risk, risk), measures = coalesce(left(p_measures, 4000), measures),
    authority_notified_at = case when p_authority_notified and authority_notified_at is null then now() else authority_notified_at end,
    subjects_notified_at = case when p_subjects_notified and subjects_notified_at is null then now() else subjects_notified_at end,
    closed_at = case when p_status = 'closed' then now() else closed_at end where id = p_id;
  insert into public.security_incident_events(incident_id, actor_id, kind, note) values (p_id, p_actor,
    case when p_status is not null then 'status:' || p_status when p_authority_notified then 'authority_notified' when p_subjects_notified then 'subjects_notified' else 'note' end, left(p_note, 1000));
  perform public.audit_record(p_actor, p_role, 'incident.update', 'incident', p_id::text, 'ok', jsonb_build_object('status', coalesce(p_status, i.status)));
  return coalesce(p_status, i.status);
end $$;

-- ===== G5 retention: policies are rows, all disabled with no period until the owner/lawyer decides; runs are dry unless applied explicitly
create table if not exists public.retention_policies (
  key text primary key, label text not null, days integer check (days is null or days >= 30),
  enabled boolean not null default false, last_run_at timestamptz, last_count integer
);
insert into public.retention_policies(key, label) values
  ('legal_mail_outbox', 'Изпратени/неуспешни правни имейли'), ('plan_notifications_read', 'Прочетени известия за плана'),
  ('order_notifications_read', 'Прочетени известия за поръчки'), ('order_buyer_contact', 'Адрес и телефон на купувача в приключени поръчки (G13)'),
  ('privacy_request_notes', 'Бележки в приключени GDPR заявки')
on conflict (key) do nothing;
alter table public.retention_policies enable row level security;
revoke all on public.retention_policies from anon, authenticated; grant select, update on public.retention_policies to service_role;

create or replace function public.retention_run(p_apply boolean, p_actor uuid, p_role text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.retention_policies; n integer; res jsonb := '{}'; on_rule boolean;
begin
  select enabled into on_rule from public.legal_rules where key = 'data_retention';
  if not coalesce(on_rule, false) then return jsonb_build_object('skipped', 'rule_off'); end if;
  for p in select * from public.retention_policies where enabled and days is not null order by key loop
    if p.key = 'legal_mail_outbox' then
      if p_apply then delete from public.legal_mail_outbox where state in ('sent', 'failed') and coalesce(sent_at, created_at) < now() - make_interval(days => p.days); get diagnostics n = row_count;
      else select count(*) into n from public.legal_mail_outbox where state in ('sent', 'failed') and coalesce(sent_at, created_at) < now() - make_interval(days => p.days); end if;
    elsif p.key = 'plan_notifications_read' then
      if p_apply then delete from public.plan_notifications where read_at is not null and read_at < now() - make_interval(days => p.days); get diagnostics n = row_count;
      else select count(*) into n from public.plan_notifications where read_at is not null and read_at < now() - make_interval(days => p.days); end if;
    elsif p.key = 'order_notifications_read' then
      if p_apply then delete from public.order_notifications where read_at is not null and read_at < now() - make_interval(days => p.days); get diagnostics n = row_count;
      else select count(*) into n from public.order_notifications where read_at is not null and read_at < now() - make_interval(days => p.days); end if;
    elsif p.key = 'order_buyer_contact' then
      if p_apply then update public.orders set shipping_address = null, buyer_phone = null where status::text in ('completed', 'cancelled')
          and (shipping_address is not null or buyer_phone is not null) and coalesce(completed_at, updated_at) < now() - make_interval(days => p.days); get diagnostics n = row_count;
      else select count(*) into n from public.orders where status::text in ('completed', 'cancelled') and (shipping_address is not null or buyer_phone is not null)
          and coalesce(completed_at, updated_at) < now() - make_interval(days => p.days); end if;
    elsif p.key = 'privacy_request_notes' then
      if p_apply then update public.privacy_requests set note = null where status in ('completed', 'rejected') and note is not null and closed_at < now() - make_interval(days => p.days); get diagnostics n = row_count;
      else select count(*) into n from public.privacy_requests where status in ('completed', 'rejected') and note is not null and closed_at < now() - make_interval(days => p.days); end if;
    else n := 0; end if;
    res := res || jsonb_build_object(p.key, n);
    if p_apply then update public.retention_policies set last_run_at = now(), last_count = n where key = p.key; end if;
  end loop;
  perform public.audit_record(p_actor, p_role, case when p_apply then 'retention.apply' else 'retention.dry_run' end, 'retention', null, 'ok', res);
  return jsonb_build_object('applied', p_apply, 'counts', res);
end $$;

-- ===== G2 helper: current marketing e-mail decision (the register itself is consent_records); only an explicit "granted" means yes
create or replace function public.marketing_opted_in(p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select decision = 'granted' from public.consent_records where subject_id = p_user and purpose = 'marketing_email' order by id desc limit 1), false)
$$;

revoke all on function public.privacy_request_submit(uuid, text, text, integer), public.privacy_request_update(uuid, text, text, boolean, integer, uuid, text),
  public.privacy_export(uuid), public.privacy_erasure_check(uuid), public.privacy_erase(uuid, uuid, text, uuid, text),
  public.incident_open(text, text, text[], integer, text, timestamptz, integer, uuid, text), public.incident_update(uuid, text, text, text, boolean, boolean, text, uuid, text),
  public.retention_run(boolean, uuid, text), public.marketing_opted_in(uuid) from public, anon, authenticated;
grant execute on function public.privacy_request_submit(uuid, text, text, integer), public.privacy_request_update(uuid, text, text, boolean, integer, uuid, text),
  public.privacy_export(uuid), public.privacy_erasure_check(uuid), public.privacy_erase(uuid, uuid, text, uuid, text),
  public.incident_open(text, text, text[], integer, text, timestamptz, integer, uuid, text), public.incident_update(uuid, text, text, text, boolean, boolean, text, uuid, text),
  public.retention_run(boolean, uuid, text), public.marketing_opted_in(uuid) to service_role;
commit;
