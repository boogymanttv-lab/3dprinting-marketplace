-- Mission 005J Phase 4: R3 withdrawal requests, R4 personalised items, R6 safety reports, R7 terms notices and reasoned restrictions,
-- R8 seller complaints, one outbox for legal e-mails. LOCAL/SANDBOX ONLY: NOT applied to Production. Requires 005j-00, 005j-01.
-- Every rule is OFF; legal windows/periods are CONFIGURABLE in legal_rules.config and are unconfirmed placeholders. Nothing here changes an order,
-- a listing or a shop automatically; records, notices and human decisions only (the one exception, a listing hidden by an operator's explicit decision, is audited).
begin;
do $$
begin
  if current_setting('printingbg.supabase_project_ref', true) = 'gyzjiwuaczfjrkztwjzm'
     and coalesce(current_setting('printingbg.allow_production', true), '') <> 'yes' then
    raise exception 'Phase 4 is not approved for Production';
  end if;
  if to_regclass('public.legal_documents') is null or to_regprocedure('public.audit_record(uuid,text,text,text,text,text,jsonb)') is null
     or to_regprocedure('public.is_shop_owner(uuid)') is null then raise exception 'Missing prerequisites 005j-00 / 005j-01'; end if;
end $$;

insert into public.legal_rules(key, enabled, config, description) values
  ('personalised_items', false, '{}', 'R4: personalised items are flagged on the listing and excluded from the withdrawal request (needs legal confirmation)'),
  ('safety_reports', false, '{"max_per_hour": 5}', 'R6: public safety report form and operator handling'),
  ('terms_notice', false, '{"min_notice_days": 15}', 'R7: versioned terms notices and reasoned restrictions; the notice period is an unconfirmed placeholder'),
  ('seller_complaints', false, '{"response_days": 15}', 'R8: seller complaint desk; the response period is an unconfirmed placeholder'),
  ('legal_mail', false, '{}', 'Sending of the legal e-mails queued by R3/R6/R7/R8')
on conflict (key) do nothing;
update public.legal_rules set config = '{"window_days": 14}' where key = 'withdrawal_button' and config = '{}'::jsonb;

-- ===== one outbox for legal e-mails (service_role only)
create table if not exists public.legal_mail_outbox (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text not null unique check (length(dedupe_key) between 3 and 200),
  kind text not null check (kind in ('withdrawal_buyer', 'withdrawal_seller', 'safety_reporter', 'safety_seller', 'terms_notice', 'restriction_notice', 'complaint_response')),
  to_email text not null check (length(to_email) between 3 and 254),
  subject text not null check (length(subject) between 1 and 200),
  body text not null check (length(body) between 1 and 5000),
  state text not null default 'pending' check (state in ('pending', 'sent', 'failed')),
  attempts integer not null default 0,
  hold_until timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create or replace function public.legal_mail_enqueue(p_dedupe text, p_kind text, p_to text, p_subject text, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare i uuid;
begin
  insert into public.legal_mail_outbox(dedupe_key, kind, to_email, subject, body) values (p_dedupe, p_kind, p_to, p_subject, p_body) on conflict (dedupe_key) do nothing returning id into i;
  if i is null then select id into i from public.legal_mail_outbox where dedupe_key = p_dedupe; end if;
  return i;
end $$;

-- ===== R4: flag on the listing (public read, owner write)
create table if not exists public.listing_legal_flags (
  listing_id uuid primary key references public.listings(id) on delete cascade,
  personalised boolean not null default false,
  personalised_note text check (length(personalised_note) <= 500),
  updated_at timestamptz not null default now()
);
alter table public.listing_legal_flags enable row level security;
drop policy if exists "listing_legal_flags public read" on public.listing_legal_flags;
drop policy if exists "listing_legal_flags owner write" on public.listing_legal_flags;
create policy "listing_legal_flags public read" on public.listing_legal_flags for select to anon, authenticated using (true);
create policy "listing_legal_flags owner write" on public.listing_legal_flags for all to authenticated
  using (exists (select 1 from public.listings l where l.id = listing_id and public.is_shop_owner(l.shop_id)))
  with check (exists (select 1 from public.listings l where l.id = listing_id and public.is_shop_owner(l.shop_id)));

-- ===== R3: withdrawal requests (a record + confirmations; no automatic refund and no order status change)
create table if not exists public.order_withdrawals (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id),
  buyer_id uuid not null,
  shop_id uuid not null,
  status text not null check (status in ('requested', 'acknowledged', 'rejected')),
  rejected_reason text check (rejected_reason in ('personalised', 'window_closed')),
  note text check (length(note) <= 1000),
  requested_at timestamptz not null default now(),
  acknowledged_at timestamptz
);
alter table public.order_withdrawals enable row level security;
drop policy if exists "order_withdrawals parties read" on public.order_withdrawals;
create policy "order_withdrawals parties read" on public.order_withdrawals for select to authenticated
  using (buyer_id = auth.uid() or public.is_shop_owner(shop_id));
create or replace function public.order_withdrawal_request(p_order uuid, p_buyer uuid, p_note text, p_window_days integer, p_personalised_rule boolean) returns public.order_withdrawals
language plpgsql security definer set search_path = public as $$
declare o public.orders; r public.order_withdrawals; reason text; since timestamptz;
begin
  select * into o from public.orders where id = p_order;
  if not found or o.buyer_id <> p_buyer then raise exception 'not_found'; end if;
  if o.status::text = 'cancelled' then raise exception 'order_cancelled'; end if;
  select * into r from public.order_withdrawals where order_id = p_order;
  if found then return r; end if;                      -- idempotent: one request per order
  since := case when o.status::text = 'completed' then o.updated_at else o.created_at end;
  if p_personalised_rule and exists (select 1 from public.listing_legal_flags f where f.listing_id = o.listing_id and f.personalised) then reason := 'personalised';
  elsif now() > since + make_interval(days => greatest(p_window_days, 0)) then reason := 'window_closed'; end if;
  insert into public.order_withdrawals(order_id, buyer_id, shop_id, status, rejected_reason, note)
    values (p_order, p_buyer, o.shop_id, case when reason is null then 'requested' else 'rejected' end, reason, left(p_note, 1000)) returning * into r;
  return r;
end $$;
create or replace function public.order_withdrawal_ack(p_id uuid, p_owner uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update public.order_withdrawals w set status = 'acknowledged', acknowledged_at = now()
   where w.id = p_id and w.status = 'requested' and exists (select 1 from public.shops s where s.id = w.shop_id and s.owner_id = p_owner);
  return found;
end $$;

-- ===== R6: safety reports
create table if not exists public.safety_reports (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id),
  shop_id uuid not null,
  reporter_id uuid,
  reporter_email text check (length(reporter_email) <= 254),
  category text not null check (category in ('unsafe_product', 'counterfeit', 'illegal', 'other')),
  description text not null check (length(description) between 10 and 2000),
  status text not null default 'new' check (status in ('new', 'in_review', 'actioned', 'dismissed')),
  decision text check (length(decision) <= 1000),
  handled_by uuid,
  handled_at timestamptz,
  created_at timestamptz not null default now(),
  check (reporter_id is not null or reporter_email is not null)
);
create index if not exists safety_reports_open_idx on public.safety_reports(status, created_at);
create or replace function public.safety_report_submit(p_listing uuid, p_reporter uuid, p_email text, p_category text, p_description text, p_max_per_hour integer) returns uuid
language plpgsql security definer set search_path = public as $$
declare l public.listings; n integer; i uuid;
begin
  select * into l from public.listings where id = p_listing;
  if not found then raise exception 'not_found'; end if;
  select count(*) into n from public.safety_reports where created_at > now() - interval '1 hour'
    and ((p_reporter is not null and reporter_id = p_reporter) or (p_reporter is null and reporter_email = lower(p_email)));
  if n >= greatest(p_max_per_hour, 1) then raise exception 'rate_limited'; end if;
  insert into public.safety_reports(listing_id, shop_id, reporter_id, reporter_email, category, description)
    values (p_listing, l.shop_id, p_reporter, lower(p_email), p_category, p_description) returning id into i;
  return i;
end $$;
create or replace function public.safety_report_decide(p_id uuid, p_status text, p_decision text, p_hide boolean, p_actor uuid, p_role text) returns uuid
language plpgsql security definer set search_path = public as $$
declare r public.safety_reports;
begin
  if p_status not in ('in_review', 'actioned', 'dismissed') then raise exception 'invalid_status'; end if;
  if p_status in ('actioned', 'dismissed') and coalesce(length(trim(p_decision)), 0) < 10 then raise exception 'decision_required'; end if;
  update public.safety_reports set status = p_status, decision = left(p_decision, 1000), handled_by = p_actor, handled_at = now() where id = p_id returning * into r;
  if not found then raise exception 'not_found'; end if;
  if p_hide and p_status = 'actioned' then update public.listings set is_active = false where id = r.listing_id; end if;   -- explicit human decision, audited below
  perform public.audit_record(p_actor, p_role, 'safety.report.decide', 'safety_report', p_id::text, 'ok', jsonb_build_object('status', p_status, 'hidden', p_hide and p_status = 'actioned'));
  return r.listing_id;
end $$;

-- ===== R7: versioned terms notices and reasoned restrictions (min notice from legal_rules.config, exception must be written down)
create table if not exists public.terms_notices (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.legal_documents(id),
  notice_sent_at timestamptz not null default now(),
  effective_at timestamptz not null,
  exception_reason text check (length(exception_reason) <= 500),
  created_by uuid,
  check (exception_reason is not null or effective_at >= notice_sent_at + interval '1 day')
);
create or replace function public.legal_min_days(p_key text, p_field text, p_default integer) returns integer
language sql stable security definer set search_path = public as $$
  select coalesce((select (config ->> p_field)::integer from public.legal_rules where key = p_key), p_default)
$$;
create or replace function public.terms_notice_create(p_document uuid, p_days integer, p_exception text, p_actor uuid, p_role text) returns uuid
language plpgsql security definer set search_path = public as $$
declare min_days integer := public.legal_min_days('terms_notice', 'min_notice_days', 15); i uuid;
begin
  if not exists (select 1 from public.legal_documents where id = p_document and status = 'published') then raise exception 'document_not_published'; end if;
  if p_days < min_days and coalesce(length(trim(p_exception)), 0) < 10 then raise exception 'notice_too_short'; end if;
  insert into public.terms_notices(document_id, effective_at, exception_reason, created_by)
    values (p_document, now() + make_interval(days => greatest(p_days, 0)), nullif(trim(p_exception), ''), p_actor) returning id into i;
  perform public.audit_record(p_actor, p_role, 'terms.notice', 'legal_document', p_document::text, 'ok', jsonb_build_object('days', p_days, 'exception', p_exception is not null));
  return i;
end $$;
create table if not exists public.seller_restrictions (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id),
  kind text not null check (kind in ('listing_limit', 'visibility_reduced', 'suspension', 'other')),
  reason_code text not null check (reason_code ~ '^[a-z_]{3,40}$'),
  reason_text text not null check (length(reason_text) between 20 and 2000),
  notified_at timestamptz not null default now(),
  effective_at timestamptz not null,
  exception_reason text check (length(exception_reason) <= 500),
  status text not null default 'notified' check (status in ('notified', 'lifted')),
  lifted_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now()
);
alter table public.seller_restrictions enable row level security;
drop policy if exists "seller_restrictions owner read" on public.seller_restrictions;
create policy "seller_restrictions owner read" on public.seller_restrictions for select to authenticated using (public.is_shop_owner(shop_id));
create or replace function public.restriction_create(p_shop uuid, p_kind text, p_code text, p_text text, p_days integer, p_exception text, p_actor uuid, p_role text) returns uuid
language plpgsql security definer set search_path = public as $$
declare min_days integer := public.legal_min_days('terms_notice', 'min_notice_days', 15); i uuid;
begin
  if p_days < min_days and coalesce(length(trim(p_exception)), 0) < 10 then raise exception 'notice_too_short'; end if;
  insert into public.seller_restrictions(shop_id, kind, reason_code, reason_text, effective_at, exception_reason, created_by)
    values (p_shop, p_kind, p_code, p_text, now() + make_interval(days => greatest(p_days, 0)), nullif(trim(p_exception), ''), p_actor) returning id into i;
  perform public.audit_record(p_actor, p_role, 'restriction.create', 'shop', p_shop::text, 'ok', jsonb_build_object('kind', p_kind, 'days', p_days, 'exception', p_exception is not null));
  return i;
end $$;

-- ===== R8: seller complaints
create table if not exists public.seller_complaints (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id),
  restriction_id uuid references public.seller_restrictions(id),
  category text not null check (category in ('restriction', 'payment', 'platform', 'other')),
  subject text not null check (length(subject) between 5 and 120),
  body text not null check (length(body) between 10 and 3000),
  status text not null default 'open' check (status in ('open', 'answered', 'closed')),
  response text check (length(response) <= 3000),
  responded_by uuid,
  responded_at timestamptz,
  due_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.seller_complaints enable row level security;
drop policy if exists "seller_complaints owner read" on public.seller_complaints;
create policy "seller_complaints owner read" on public.seller_complaints for select to authenticated using (public.is_shop_owner(shop_id));
create or replace function public.seller_complaint_submit(p_shop uuid, p_restriction uuid, p_category text, p_subject text, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare i uuid; n integer;
begin
  select count(*) into n from public.seller_complaints where shop_id = p_shop and created_at > now() - interval '1 day';
  if n >= 5 then raise exception 'rate_limited'; end if;
  if p_restriction is not null and not exists (select 1 from public.seller_restrictions where id = p_restriction and shop_id = p_shop) then raise exception 'not_found'; end if;
  insert into public.seller_complaints(shop_id, restriction_id, category, subject, body, due_at)
    values (p_shop, p_restriction, p_category, p_subject, p_body, now() + make_interval(days => public.legal_min_days('seller_complaints', 'response_days', 15))) returning id into i;
  return i;
end $$;
create or replace function public.seller_complaint_respond(p_id uuid, p_response text, p_actor uuid, p_role text) returns uuid
language plpgsql security definer set search_path = public as $$
declare c public.seller_complaints;
begin
  if coalesce(length(trim(p_response)), 0) < 10 then raise exception 'response_required'; end if;
  update public.seller_complaints set status = 'answered', response = left(p_response, 3000), responded_by = p_actor, responded_at = now() where id = p_id and status = 'open' returning * into c;
  if not found then raise exception 'not_found'; end if;
  perform public.audit_record(p_actor, p_role, 'complaint.respond', 'seller_complaint', p_id::text, 'ok', '{}');
  return c.shop_id;
end $$;

-- ===== privileges: browser roles read only what the policies above allow; every write goes through the service-role functions
alter table public.legal_mail_outbox enable row level security; alter table public.safety_reports enable row level security; alter table public.terms_notices enable row level security;
revoke all on public.legal_mail_outbox, public.safety_reports, public.terms_notices, public.order_withdrawals, public.seller_restrictions, public.seller_complaints, public.listing_legal_flags from anon, authenticated;
grant select on public.listing_legal_flags to anon, authenticated;
grant insert, update, delete on public.listing_legal_flags to authenticated;
grant select on public.order_withdrawals, public.seller_restrictions, public.seller_complaints to authenticated;
grant all on public.legal_mail_outbox, public.safety_reports, public.terms_notices, public.order_withdrawals, public.seller_restrictions, public.seller_complaints, public.listing_legal_flags to service_role;
revoke all on function public.legal_mail_enqueue(text, text, text, text, text), public.order_withdrawal_request(uuid, uuid, text, integer, boolean), public.order_withdrawal_ack(uuid, uuid),
  public.safety_report_submit(uuid, uuid, text, text, text, integer), public.safety_report_decide(uuid, text, text, boolean, uuid, text), public.legal_min_days(text, text, integer),
  public.terms_notice_create(uuid, integer, text, uuid, text), public.restriction_create(uuid, text, text, text, integer, text, uuid, text),
  public.seller_complaint_submit(uuid, uuid, text, text, text), public.seller_complaint_respond(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.legal_mail_enqueue(text, text, text, text, text), public.order_withdrawal_request(uuid, uuid, text, integer, boolean), public.order_withdrawal_ack(uuid, uuid),
  public.safety_report_submit(uuid, uuid, text, text, text, integer), public.safety_report_decide(uuid, text, text, boolean, uuid, text), public.legal_min_days(text, text, integer),
  public.terms_notice_create(uuid, integer, text, uuid, text), public.restriction_create(uuid, text, text, text, integer, text, uuid, text),
  public.seller_complaint_submit(uuid, uuid, text, text, text), public.seller_complaint_respond(uuid, text, uuid, text) to service_role;
commit;
