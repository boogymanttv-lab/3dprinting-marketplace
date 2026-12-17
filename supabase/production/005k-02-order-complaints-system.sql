-- Mission 005J D51: complete order complaints system on top of 005k-01 (LOCAL ONLY, NOT applied to Production; the rule `order_complaints` stays DISABLED).
--  * history (order_complaint_events) + administrative audit for every state change
--  * evidence metadata (order_complaint_evidence) + a PRIVATE storage bucket (no storage policies: only the server, after an access check, reads/writes)
--  * actions: submit (replaced, adds history), respond (seller), close (buyer), escalate (buyer), admin decision, sweep (replaced: 48 h reminder / 72 h escalation, history)
--  * notice queue: events carry notified_at; the app flushes them into the existing legal_mail_outbox with a dedupe key per event and recipient
-- The 48/72 h targets are INTERNAL operational goals; nothing here limits the buyer's legal rights (a buyer can escalate or close at any time).
-- Reversible: 005k-02-rollback.sql (tables moved to rollback_archive_d51, data kept; functions back to the 005k-01 definitions).
begin;
do $$
begin
  if current_setting('printingbg.supabase_project_ref', true) = 'gyzjiwuaczfjrkztwjzm'
     and coalesce(current_setting('printingbg.allow_production', true), '') <> 'yes' then
    raise exception 'Not approved for Production';
  end if;
  if to_regclass('public.order_complaints') is null or to_regclass('public.legal_mail_outbox') is null or to_regprocedure('public.order_complaints_sweep(timestamptz)') is null then
    raise exception 'Missing 005k-01 prerequisites';
  end if;
end $$;

alter table public.legal_mail_outbox drop constraint if exists legal_mail_outbox_kind_check;
alter table public.legal_mail_outbox add constraint legal_mail_outbox_kind_check check (kind in
  ('withdrawal_buyer', 'withdrawal_seller', 'safety_reporter', 'safety_seller', 'terms_notice', 'restriction_notice', 'complaint_response', 'connect_closed', 'order_complaint'));

alter table public.order_complaints add column if not exists escalated_by text check (escalated_by in ('system', 'buyer'));
alter table public.order_complaints add column if not exists closed_at timestamptz;
alter table public.order_complaints add column if not exists closed_by_role text check (closed_by_role in ('buyer', 'admin'));
alter table public.order_complaints add column if not exists resolution text check (length(resolution) <= 3000);
alter table public.order_complaints add column if not exists admin_response text check (length(admin_response) <= 3000);

create table if not exists public.order_complaint_events (
  id uuid primary key default gen_random_uuid(),
  complaint_id uuid not null references public.order_complaints(id),
  actor_id uuid,
  actor_role text not null check (actor_role in ('buyer', 'seller', 'admin', 'system')),
  action text not null check (action in ('submitted', 'responded', 'reminded', 'escalated', 'closed', 'admin_decision', 'evidence_added')),
  note text check (length(note) <= 3000),
  notified_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists order_complaint_events_c on public.order_complaint_events(complaint_id, created_at);
create index if not exists order_complaint_events_unnotified on public.order_complaint_events(created_at) where notified_at is null;

create table if not exists public.order_complaint_evidence (
  id uuid primary key default gen_random_uuid(),
  complaint_id uuid not null references public.order_complaints(id),
  uploaded_by uuid not null,
  uploader_role text not null check (uploader_role in ('buyer', 'seller', 'admin')),
  path text not null unique check (length(path) between 10 and 200),
  mime text not null check (mime in ('image/png', 'image/jpeg', 'image/webp', 'application/pdf')),
  bytes integer not null check (bytes between 12 and 5242880),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
create index if not exists order_complaint_evidence_c on public.order_complaint_evidence(complaint_id);

alter table public.order_complaint_events enable row level security;
alter table public.order_complaint_evidence enable row level security;
drop policy if exists "order_complaint_events parties read" on public.order_complaint_events;
create policy "order_complaint_events parties read" on public.order_complaint_events for select to authenticated using (exists (
  select 1 from public.order_complaints c where c.id = complaint_id and (c.buyer_id = auth.uid() or public.is_shop_owner(c.shop_id))));
drop policy if exists "order_complaint_evidence parties read" on public.order_complaint_evidence;
create policy "order_complaint_evidence parties read" on public.order_complaint_evidence for select to authenticated using (exists (
  select 1 from public.order_complaints c where c.id = complaint_id and (c.buyer_id = auth.uid() or public.is_shop_owner(c.shop_id))));
revoke all on public.order_complaint_events, public.order_complaint_evidence from anon, authenticated;
grant select on public.order_complaint_events, public.order_complaint_evidence to authenticated;
-- The administrative queue reads these tables with the service role (found in the Sandbox E2E: without this grant the queue was empty). Read only; every write goes through the functions.
grant select on public.order_complaints, public.order_complaint_events, public.order_complaint_evidence to service_role;

-- Private bucket for evidence: no policies on storage.objects, so neither anon nor authenticated can read or write; the server uses short signed URLs after checking the party.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('order-complaint-evidence', 'order-complaint-evidence', false, 5242880, array['image/png', 'image/jpeg', 'image/webp', 'application/pdf'])
    on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
  end if;
end $$;

create or replace function public.order_complaint_role(p_id uuid, p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when c.buyer_id = p_user then 'buyer' when exists (select 1 from public.shops s where s.id = c.shop_id and s.owner_id = p_user) then 'seller' end
  from public.order_complaints c where c.id = p_id
$$;

-- one place that writes history + administrative audit
create or replace function public.order_complaint_log(p_id uuid, p_actor uuid, p_role text, p_action text, p_note text) returns uuid
language plpgsql security definer set search_path = public as $$
declare e uuid;
begin
  insert into public.order_complaint_events(complaint_id, actor_id, actor_role, action, note, notified_at)
    values (p_id, p_actor, p_role, p_action, left(p_note, 3000), case when p_action = 'evidence_added' then now() end) returning id into e;
  perform public.audit_record(p_actor, p_role, 'order_complaint.' || p_action, 'order_complaint', p_id::text, 'ok', jsonb_build_object('event', e));
  return e;
end $$;

create or replace function public.order_complaint_submit(p_order uuid, p_buyer uuid, p_category text, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare o public.orders; i uuid; rh integer; eh integer;
begin
  select * into o from public.orders where id = p_order and buyer_id = p_buyer;
  if not found or exists (select 1 from public.shops s where s.id = o.shop_id and s.owner_id = p_buyer) then raise exception 'not_found'; end if;
  if (select count(*) from public.order_complaints where buyer_id = p_buyer and created_at > now() - interval '1 day') >= 5 then raise exception 'rate_limited'; end if;
  select coalesce((config->>'reminder_hours')::int, 48), coalesce((config->>'escalation_hours')::int, 72) into rh, eh from public.legal_rules where key = 'order_complaints';
  rh := coalesce(rh, 48); eh := coalesce(eh, 72);
  insert into public.order_complaints(order_id, buyer_id, shop_id, category, body, remind_at, escalate_at)
    values (o.id, p_buyer, o.shop_id, p_category, p_body, now() + make_interval(hours => rh), now() + make_interval(hours => eh)) returning id into i;
  perform public.order_complaint_log(i, p_buyer, 'buyer', 'submitted', null);
  return i;
exception when unique_violation then raise exception 'already_open';
end $$;

create or replace function public.order_complaint_respond(p_id uuid, p_actor uuid, p_response text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(length(trim(p_response)), 0) < 10 then raise exception 'response_required'; end if;
  update public.order_complaints c set status = 'answered', response = left(p_response, 3000), responded_at = now()
   where c.id = p_id and c.status in ('open', 'escalated') and public.order_complaint_role(c.id, p_actor) = 'seller';
  if not found then return false; end if;
  perform public.order_complaint_log(p_id, p_actor, 'seller', 'responded', p_response);
  return true;
end $$;

create or replace function public.order_complaint_close(p_id uuid, p_buyer uuid, p_note text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update public.order_complaints c set status = 'closed', closed_at = now(), closed_by_role = 'buyer', resolution = left(nullif(trim(p_note), ''), 3000)
   where c.id = p_id and c.buyer_id = p_buyer and c.status in ('open', 'answered', 'escalated');
  if not found then return false; end if;
  perform public.order_complaint_log(p_id, p_buyer, 'buyer', 'closed', p_note);
  return true;
end $$;

create or replace function public.order_complaint_escalate(p_id uuid, p_buyer uuid, p_reason text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update public.order_complaints c set status = 'escalated', escalated_at = now(), escalated_by = 'buyer'
   where c.id = p_id and c.buyer_id = p_buyer and c.status in ('open', 'answered');
  if not found then return false; end if;
  perform public.order_complaint_log(p_id, p_buyer, 'buyer', 'escalated', p_reason);
  return true;
end $$;

create or replace function public.order_complaint_admin_decide(p_id uuid, p_actor uuid, p_role text, p_response text, p_close boolean) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(length(trim(p_response)), 0) < 10 then raise exception 'response_required'; end if;
  update public.order_complaints c set admin_response = left(p_response, 3000),
      status = case when p_close then 'closed' else 'answered' end,
      closed_at = case when p_close then now() else closed_at end, closed_by_role = case when p_close then 'admin' else closed_by_role end
   where c.id = p_id and c.status = 'escalated';
  if not found then return false; end if;
  perform public.order_complaint_log(p_id, p_actor, 'admin', 'admin_decision', p_response);
  if p_close then perform public.audit_record(p_actor, p_role, 'order_complaint.admin_close', 'order_complaint', p_id::text, 'ok', '{}'::jsonb); end if;
  return true;
end $$;

-- Marks (never sends). Reminder after remind_at, escalation after escalate_at; each exactly once, each recorded in the history.
create or replace function public.order_complaints_sweep(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r integer := 0; e integer := 0; x record;
begin
  for x in update public.order_complaints set reminded_at = p_now where status = 'open' and reminded_at is null and remind_at <= p_now and escalate_at > p_now returning id loop
    perform public.order_complaint_log(x.id, null, 'system', 'reminded', null); r := r + 1;
  end loop;
  for x in update public.order_complaints set status = 'escalated', escalated_at = p_now, escalated_by = 'system', reminded_at = coalesce(reminded_at, p_now)
             where status = 'open' and escalate_at <= p_now returning id loop
    perform public.order_complaint_log(x.id, null, 'system', 'escalated', null); e := e + 1;
  end loop;
  return jsonb_build_object('reminded', r, 'escalated', e);
end $$;

create or replace function public.order_complaint_evidence_add(p_id uuid, p_actor uuid, p_staff boolean, p_path text, p_mime text, p_bytes integer, p_sha text) returns uuid
language plpgsql security definer set search_path = public as $$
declare r text; st text; i uuid;
begin
  r := coalesce(public.order_complaint_role(p_id, p_actor), case when p_staff then 'admin' end);
  if r is null then raise exception 'not_found'; end if;
  select status into st from public.order_complaints where id = p_id for update;
  if st = 'closed' then raise exception 'closed'; end if;
  if (select count(*) from public.order_complaint_evidence where complaint_id = p_id) >= 8 then raise exception 'limit_reached'; end if;
  insert into public.order_complaint_evidence(complaint_id, uploaded_by, uploader_role, path, mime, bytes, sha256) values (p_id, p_actor, r, p_path, p_mime, p_bytes, p_sha) returning id into i;
  perform public.order_complaint_log(p_id, p_actor, r, 'evidence_added', null);
  return i;
end $$;

create or replace function public.order_complaint_evidence_path(p_evidence uuid, p_user uuid, p_staff boolean) returns text
language sql stable security definer set search_path = public as $$
  select e.path from public.order_complaint_evidence e where e.id = p_evidence and (p_staff or public.order_complaint_role(e.complaint_id, p_user) is not null)
$$;

-- Read model for the API: only for a party or staff.
create or replace function public.order_complaint_view(p_id uuid, p_user uuid, p_staff boolean) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r text; c public.order_complaints;
begin
  r := coalesce(public.order_complaint_role(p_id, p_user), case when p_staff then 'admin' end);
  if r is null then return null; end if;
  select * into c from public.order_complaints where id = p_id;
  return jsonb_build_object('role', r,
    'complaint', jsonb_build_object('id', c.id, 'order_id', c.order_id, 'category', c.category, 'body', c.body, 'status', c.status, 'response', c.response, 'admin_response', c.admin_response,
      'created_at', c.created_at, 'remind_at', c.remind_at, 'escalate_at', c.escalate_at, 'escalated_at', c.escalated_at, 'closed_at', c.closed_at, 'resolution', c.resolution),
    'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'actor_role', e.actor_role, 'action', e.action, 'note', e.note, 'created_at', e.created_at) order by e.created_at, e.id)
                         from public.order_complaint_events e where e.complaint_id = p_id), '[]'::jsonb),
    'evidence', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'uploader_role', v.uploader_role, 'mime', v.mime, 'bytes', v.bytes, 'created_at', v.created_at) order by v.created_at)
                          from public.order_complaint_evidence v where v.complaint_id = p_id), '[]'::jsonb));
end $$;

-- Notice queue. The e-mail address of a seller is the shop owner's; resolved here so the application never reads auth.users.
create or replace function public.order_complaint_pending_notices(p_limit integer default 20) returns table(
  event_id uuid, complaint_id uuid, action text, actor_role text, note text, order_id uuid, buyer_email text, seller_email text)
language sql stable security definer set search_path = public as $$
  select e.id, e.complaint_id, e.action, e.actor_role, e.note, c.order_id,
         (select u.email::text from auth.users u where u.id = c.buyer_id),
         (select u.email::text from public.shops s join auth.users u on u.id = s.owner_id where s.id = c.shop_id)
  from public.order_complaint_events e join public.order_complaints c on c.id = e.complaint_id
  where e.notified_at is null order by e.created_at, e.id limit greatest(1, least(p_limit, 100))
$$;
create or replace function public.order_complaint_mark_notified(p_event uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin update public.order_complaint_events set notified_at = now() where id = p_event and notified_at is null; return found; end $$;

revoke execute on function public.order_complaint_role(uuid, uuid), public.order_complaint_log(uuid, uuid, text, text, text), public.order_complaint_close(uuid, uuid, text), public.order_complaint_escalate(uuid, uuid, text),
  public.order_complaint_admin_decide(uuid, uuid, text, text, boolean), public.order_complaint_evidence_add(uuid, uuid, boolean, text, text, integer, text),
  public.order_complaint_evidence_path(uuid, uuid, boolean), public.order_complaint_view(uuid, uuid, boolean), public.order_complaint_pending_notices(integer), public.order_complaint_mark_notified(uuid),
  public.order_complaint_submit(uuid, uuid, text, text), public.order_complaint_respond(uuid, uuid, text), public.order_complaints_sweep(timestamptz) from public, anon, authenticated;
grant execute on function public.order_complaint_role(uuid, uuid), public.order_complaint_log(uuid, uuid, text, text, text), public.order_complaint_close(uuid, uuid, text), public.order_complaint_escalate(uuid, uuid, text),
  public.order_complaint_admin_decide(uuid, uuid, text, text, boolean), public.order_complaint_evidence_add(uuid, uuid, boolean, text, text, integer, text),
  public.order_complaint_evidence_path(uuid, uuid, boolean), public.order_complaint_view(uuid, uuid, boolean), public.order_complaint_pending_notices(integer), public.order_complaint_mark_notified(uuid),
  public.order_complaint_submit(uuid, uuid, text, text), public.order_complaint_respond(uuid, uuid, text), public.order_complaints_sweep(timestamptz) to service_role;
notify pgrst, 'reload schema';
commit;
