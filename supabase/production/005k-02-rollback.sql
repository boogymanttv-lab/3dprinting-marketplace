-- Rollback of 005k-02: functions back to the 005k-01 definitions; history/evidence tables moved to rollback_archive_d51 (data kept). The wider legal_mail_outbox kind list and the extra
-- order_complaints columns are harmless and kept. The private storage bucket and its objects are NOT touched (delete them in the Dashboard only after the archive is no longer needed).
begin;
create schema if not exists rollback_archive_d51;
create or replace function public.order_complaint_submit(p_order uuid, p_buyer uuid, p_category text, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare o public.orders; i uuid; rh integer; eh integer;
begin
  select * into o from public.orders where id = p_order and buyer_id = p_buyer;
  if not found then raise exception 'not_found'; end if;
  if (select count(*) from public.order_complaints where buyer_id = p_buyer and created_at > now() - interval '1 day') >= 5 then raise exception 'rate_limited'; end if;
  select coalesce((config->>'reminder_hours')::int, 48), coalesce((config->>'escalation_hours')::int, 72) into rh, eh from public.legal_rules where key = 'order_complaints';
  rh := coalesce(rh, 48); eh := coalesce(eh, 72);
  insert into public.order_complaints(order_id, buyer_id, shop_id, category, body, remind_at, escalate_at)
    values (o.id, p_buyer, o.shop_id, p_category, p_body, now() + make_interval(hours => rh), now() + make_interval(hours => eh)) returning id into i;
  return i;
exception when unique_violation then raise exception 'already_open';
end $$;
create or replace function public.order_complaint_respond(p_id uuid, p_actor uuid, p_response text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(length(trim(p_response)), 0) < 10 then raise exception 'response_required'; end if;
  update public.order_complaints c set status = 'answered', response = left(p_response, 3000), responded_at = now()
   where c.id = p_id and c.status in ('open', 'escalated') and exists (select 1 from public.shops s where s.id = c.shop_id and s.owner_id = p_actor);
  return found;
end $$;
create or replace function public.order_complaints_sweep(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r integer; e integer; x record;
begin
  update public.order_complaints set reminded_at = p_now where status = 'open' and reminded_at is null and remind_at <= p_now and escalate_at > p_now;
  get diagnostics r = row_count;
  e := 0;
  for x in update public.order_complaints set status = 'escalated', escalated_at = p_now, reminded_at = coalesce(reminded_at, p_now)
             where status = 'open' and escalate_at <= p_now returning id loop
    perform public.audit_record(null, 'system', 'order_complaint.escalate', 'order_complaint', x.id::text, 'ok', '{}'::jsonb);
    e := e + 1;
  end loop;
  return jsonb_build_object('reminded', r, 'escalated', e);
end $$;
drop function if exists public.order_complaint_close(uuid, uuid, text); drop function if exists public.order_complaint_escalate(uuid, uuid, text);
drop function if exists public.order_complaint_admin_decide(uuid, uuid, text, text, boolean); drop function if exists public.order_complaint_evidence_add(uuid, uuid, boolean, text, text, integer, text);
drop function if exists public.order_complaint_evidence_path(uuid, uuid, boolean); drop function if exists public.order_complaint_view(uuid, uuid, boolean);
drop function if exists public.order_complaint_pending_notices(integer); drop function if exists public.order_complaint_mark_notified(uuid);
drop function if exists public.order_complaint_log(uuid, uuid, text, text, text); drop function if exists public.order_complaint_role(uuid, uuid);
do $$ declare sch text; begin
  if to_regclass('public.order_complaint_events') is not null then
    sch := 'rollback_archive_d51'; -- a repeated rollback archives into a time-stamped schema instead of failing
    if to_regclass(sch || '.order_complaint_events') is not null then sch := sch || '_' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'); execute format('create schema if not exists %I', sch); end if;
    execute format('alter table public.order_complaint_events set schema %I', sch); end if;
  if to_regclass('public.order_complaint_evidence') is not null then
    sch := 'rollback_archive_d51'; -- a repeated rollback archives into a time-stamped schema instead of failing
    if to_regclass(sch || '.order_complaint_evidence') is not null then sch := sch || '_' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'); execute format('create schema if not exists %I', sch); end if;
    execute format('alter table public.order_complaint_evidence set schema %I', sch); end if;
end $$;
notify pgrst, 'reload schema';
commit;
