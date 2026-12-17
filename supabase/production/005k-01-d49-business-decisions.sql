-- Mission 005J D49 (owner-approved business decisions; LOCAL ONLY, NOT applied to Production, no rule is enabled):
--  O4: after the grace period the producer's own choice is kept; WITHOUT a choice the OLDEST eligible listings stay (was: newest). Redefines 4 existing functions,
--      identical to their 005g-02 / 005h-01 definitions except the ordering `created_at asc, id asc`. No row is changed by this file.
--  B4: terms_notice min notice = 30 days (rule stays disabled).  Config for B3 (seller confirmation window 30 days) and O1/O2 (order complaints 48 h reminder / 72 h escalation).
--  O1/O2: hybrid complaints through orders: order_complaints + submit / respond / sweep. Sweep only MARKS reminder/escalation (and writes an audit record); e-mails are queued by the app later.
-- Reversible: 005k-01-rollback.sql (functions back to newest-first, complaints table moved out of public without dropping data).
begin;
do $$
begin
  if current_setting('printingbg.supabase_project_ref', true) = 'gyzjiwuaczfjrkztwjzm'
     and coalesce(current_setting('printingbg.allow_production', true), '') <> 'yes' then
    raise exception 'Not approved for Production';
  end if;
  if to_regclass('public.legal_rules') is null or to_regclass('public.orders') is null or to_regprocedure('public.plan_transition_apply(uuid)') is null then
    raise exception 'Missing 005j-05 / 005g prerequisites';
  end if;
end $$;

-- ===== O4: keep the OLDEST eligible listings when the producer made no choice
create or replace function public.plan_transition_preview(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare t record; cur integer; fut integer; known boolean; active integer; hidden integer; affected jsonb; ends timestamptz;
begin
  select * into t from public.plan_transition where singleton;
  select c.cap_value, c.shop_exists into cur, known from public.shop_current_cap(p_shop) c;
  if not coalesce(known, false) then return jsonb_build_object('found', false); end if;
  select f.cap_value into fut from public.shop_future_cap(p_shop) f;
  select count(*) into active from public.listings where shop_id = p_shop and is_active and not is_request_order;
  select count(*) into hidden from public.listings where shop_id = p_shop and hidden_reason = 'plan_limit' and not is_active;
  -- deterministic order: the seller's choices first, then newest published first, id as the last tie-breaker
  select coalesce(jsonb_agg(x.id order by x.rn), '[]') into affected from (
    select l.id, row_number() over (order by (c.listing_id is null), l.created_at asc, l.id asc) rn
    from public.listings l left join public.plan_transition_choices c on c.shop_id = l.shop_id and c.listing_id = l.id
    where l.shop_id = p_shop and l.is_active and not l.is_request_order) x
    where fut is not null and x.rn > fut;
  ends := case when t.started_at is null then null else t.started_at + make_interval(days => t.grace_days) end;
  return jsonb_build_object('found', true, 'phase', public.plan_transition_phase(), 'grace_days', t.grace_days, 'started_at', t.started_at, 'ends_at', ends,
    'current_cap', cur, 'future_cap', fut, 'active', active, 'hidden_by_limit', hidden, 'affected_ids', affected, 'affected', jsonb_array_length(affected));
end $$;
create or replace function public.plan_transition_apply(p_shop uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare cap integer; known boolean; hidden integer := 0; ends timestamptz;
begin
  if public.plan_transition_phase() <> 'enforced' then return 0; end if;
  perform 1 from public.shops where id = p_shop for update;
  select c.cap_value, c.shop_exists into cap, known from public.shop_current_cap(p_shop) c;
  if not coalesce(known, false) then return 0; end if;
  if cap is not null then
    with ranked as (
      select l.id, row_number() over (order by (c.listing_id is null), l.created_at asc, l.id asc) rn
      from public.listings l left join public.plan_transition_choices c on c.shop_id = l.shop_id and c.listing_id = l.id
      where l.shop_id = p_shop and l.is_active and not l.is_request_order)
    update public.listings l set is_active = false, hidden_reason = 'plan_limit', hidden_at = now()
      from ranked r where l.id = r.id and r.rn > cap;
    get diagnostics hidden = row_count;
  end if;
  select t.started_at + make_interval(days => t.grace_days) into ends from public.plan_transition t where t.singleton;
  perform public.plan_notify(p_shop, 'limit_applied', 'limit_applied:' || p_shop || ':' || ends::text, jsonb_build_object('cap', cap));
  if hidden > 0 then
    perform public.plan_notify(p_shop, 'listings_hidden', 'listings_hidden:' || p_shop || ':' || ends::text, jsonb_build_object('hidden', hidden, 'cap', cap));
  end if;
  return hidden;
end $$;
create or replace function public.plan_transition_reactivate(p_shop uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare cap integer; known boolean; active integer; room integer; n integer := 0;
begin
  perform 1 from public.shops where id = p_shop for update;
  select c.cap_value, c.shop_exists into cap, known from public.shop_current_cap(p_shop) c;
  if not coalesce(known, false) then return 0; end if;
  select count(*) into active from public.listings where shop_id = p_shop and is_active and not is_request_order;
  room := case when cap is null then 1000000 else greatest(cap - active, 0) end;
  if room = 0 then return 0; end if;
  with pick as (
    select l.id from public.listings l left join public.plan_transition_choices c on c.shop_id = l.shop_id and c.listing_id = l.id
    where l.shop_id = p_shop and l.hidden_reason = 'plan_limit' and not l.is_active and l.archived_at is null
      and l.moderation_status is distinct from 'flagged' and not l.is_request_order
    order by (c.listing_id is null), l.created_at asc, l.id asc limit room)
  update public.listings l set is_active = true, hidden_reason = null, hidden_at = null from pick where l.id = pick.id;
  get diagnostics n = row_count;
  return n;
end $$;
create or replace function public.billing_enforce_shop_limit(p_shop uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare cap integer; known boolean; hidden integer := 0;
begin
  perform 1 from public.shops where id = p_shop for update;
  select c.cap_value, c.shop_exists into cap, known from public.shop_current_cap(p_shop) c;
  if not coalesce(known, false) or cap is null then return 0; end if;
  with ranked as (
    select l.id, row_number() over (order by (c.listing_id is null), l.created_at asc, l.id asc) rn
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

-- ===== B3 / B4 / O1 / O2 configuration (rules stay DISABLED; the owner decided the numbers, legal confirmation is still pending)
update public.legal_rules set config = config || '{"min_notice_days": 30}'::jsonb where key = 'terms_notice';
insert into public.legal_rules(key, description, config) values
  ('seller_confirmation', 'Producer confirmation window after rules are enabled (owner decision B3: 30 days; legal basis unconfirmed, DISABLED)', '{"window_days": 30}'),
  ('order_complaints', 'Hybrid complaints through orders: reminder after 48 h without a seller answer, admin escalation after 72 h (internal targets, not legal limits; DISABLED)', '{"reminder_hours": 48, "escalation_hours": 72}')
on conflict (key) do nothing;

-- ===== O1/O2: complaints through orders
create table if not exists public.order_complaints (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  buyer_id uuid not null,
  shop_id uuid not null,
  category text not null check (category in ('defect', 'not_received', 'not_as_described', 'other')),
  body text not null check (length(body) between 10 and 3000),
  status text not null default 'open' check (status in ('open', 'answered', 'escalated', 'closed')),
  response text check (length(response) <= 3000),
  responded_at timestamptz,
  remind_at timestamptz not null,
  escalate_at timestamptz not null,
  reminded_at timestamptz,
  escalated_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists order_complaints_one_open on public.order_complaints(order_id) where status in ('open', 'escalated');
create index if not exists order_complaints_due on public.order_complaints(status, remind_at, escalate_at);
alter table public.order_complaints enable row level security;
drop policy if exists "order_complaints buyer or shop read" on public.order_complaints;
create policy "order_complaints buyer or shop read" on public.order_complaints for select to authenticated using (buyer_id = auth.uid() or public.is_shop_owner(shop_id));
revoke all on public.order_complaints from anon, authenticated;
grant select on public.order_complaints to authenticated;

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

-- Marks (never sends): complaints past remind_at without an answer get reminded_at; past escalate_at get status 'escalated' + audit record for the admin queue.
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
revoke execute on function public.order_complaint_submit(uuid, uuid, text, text), public.order_complaint_respond(uuid, uuid, text), public.order_complaints_sweep(timestamptz) from public, anon, authenticated;
grant execute on function public.order_complaint_submit(uuid, uuid, text, text), public.order_complaint_respond(uuid, uuid, text), public.order_complaints_sweep(timestamptz) to service_role;
notify pgrst, 'reload schema';
commit;
