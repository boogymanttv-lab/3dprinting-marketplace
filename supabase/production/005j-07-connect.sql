-- Mission 005J Phase 6: U5 seller type / declared trader status / Stripe KYC mirror, U6 additive backfill, G4 controlled end of the Stripe link,
-- G2 marketing recipients from consent only. LOCAL/SANDBOX ONLY: NOT applied to Production. Requires 005j-00, 005j-05, 005j-06.
-- Additive: no column is dropped, no existing value is changed, seller_type and verification_status are NEVER written here (legal status is not decided automatically).
begin;
do $$
begin
  if current_setting('printingbg.supabase_project_ref', true) = 'gyzjiwuaczfjrkztwjzm'
     and coalesce(current_setting('printingbg.allow_production', true), '') <> 'yes' then
    raise exception 'Phase 6 is not approved for Production';
  end if;
  if to_regclass('public.seller_profiles') is null or to_regprocedure('public.marketing_opted_in(uuid)') is null
     or to_regclass('public.legal_mail_outbox') is null then raise exception 'Missing prerequisites 005j-00 / 005j-05 / 005j-06'; end if;
end $$;

-- ===== U5 mirror of the Stripe state (the shops flags stay the source for charging; this is for review, eligibility and history)
alter table public.seller_profiles
  add column if not exists stripe_state text not null default 'not_connected'
    check (stripe_state in ('not_connected', 'unknown', 'onboarding_incomplete', 'verification_pending', 'info_required', 'enabled', 'closed', 'config_error', 'disabled', 'pilot_restricted')),
  add column if not exists stripe_entity_type text check (stripe_entity_type is null or stripe_entity_type in ('individual', 'company', 'other')),
  add column if not exists stripe_type_review boolean not null default false,
  add column if not exists stripe_synced_at timestamptz,
  add column if not exists stripe_state_changed_at timestamptz;

-- Records what Stripe reports. A mismatch between the declared type and Stripe's entity type only raises a flag for a human; nothing is changed or blocked here.
create or replace function public.seller_stripe_sync(p_shop uuid, p_state text, p_entity text) returns boolean
language plpgsql security definer set search_path = public as $$
declare sp public.seller_profiles; ent text; review boolean; changed boolean;
begin
  select * into sp from public.seller_profiles where shop_id = p_shop for update;
  if not found then return false; end if;
  ent := case when p_entity is null then null when p_entity in ('individual', 'company') then p_entity else 'other' end;
  review := ent is not null and sp.seller_type <> 'unset' and (
    (sp.seller_type = 'trader_company' and ent <> 'company') or (sp.seller_type in ('hobbyist', 'trader_individual') and ent <> 'individual'));
  changed := sp.stripe_state is distinct from p_state;
  update public.seller_profiles set stripe_state = p_state, stripe_entity_type = coalesce(ent, stripe_entity_type), stripe_type_review = review,
    stripe_synced_at = now(), stripe_state_changed_at = case when changed then now() else stripe_state_changed_at end where shop_id = p_shop;
  if changed or review is distinct from sp.stripe_type_review then
    perform public.audit_record(null, 'system', 'seller.stripe_state', 'shop', p_shop::text, 'ok',
      jsonb_build_object('from', sp.stripe_state, 'to', p_state, 'type_review', review));
  end if;
  return changed;
end $$;

-- ===== U6 backfill (idempotent, only fills the mirror from the flags the shops already have; never touches type or verification)
update public.seller_profiles sp set stripe_state = case
    when s.stripe_connect_charges_enabled then 'enabled' when s.stripe_connect_account_id is not null then 'unknown' else 'not_connected' end
  from public.shops s where s.id = sp.shop_id and sp.stripe_synced_at is null and sp.stripe_state = 'not_connected'
   and (s.stripe_connect_charges_enabled or s.stripe_connect_account_id is not null);

-- ===== G4 controlled end of the Stripe link. The account itself belongs to the seller (Full Dashboard) and the platform has no right to close it;
-- we archive the link, stop card payments for the shop and tell the owner. No Stripe write happens.
create table if not exists public.connect_link_archive (
  id bigserial primary key, shop_id uuid not null, account_id text not null, live boolean not null,
  request_id uuid, closed_by uuid, closed_at timestamptz not null default now()
);
drop trigger if exists connect_link_archive_append_only on public.connect_link_archive;
create trigger connect_link_archive_append_only before update or delete on public.connect_link_archive for each row execute function public.append_only();
alter table public.connect_link_archive enable row level security;
revoke all on public.connect_link_archive from anon, authenticated;
grant select, insert on public.connect_link_archive to service_role; grant usage, select on sequence public.connect_link_archive_id_seq to service_role;

alter table public.legal_mail_outbox drop constraint if exists legal_mail_outbox_kind_check;
alter table public.legal_mail_outbox add constraint legal_mail_outbox_kind_check check (kind in
  ('withdrawal_buyer', 'withdrawal_seller', 'safety_reporter', 'safety_seller', 'terms_notice', 'restriction_notice', 'complaint_response', 'connect_closed'));

-- read-only: what would stop the link from being ended (Stripe-side checks are added by the caller)
create or replace function public.connect_unlink_check(p_shop uuid, p_live boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b jsonb := '[]'; n integer; acc text;
begin
  execute format('select %I from public.shops where id = $1', case when p_live then 'stripe_live_connect_account_id' else 'stripe_connect_account_id' end) into acc using p_shop;
  if acc is null then b := b || jsonb_build_object('code', 'no_connect_account', 'count', 1); end if;
  select count(*) into n from public.orders where shop_id = p_shop and status::text not in ('completed', 'cancelled');
  if n > 0 then b := b || jsonb_build_object('code', 'open_orders', 'count', n); end if;
  select count(*) into n from public.commission_charges where shop_id = p_shop and reconcile_needed;
  if n > 0 then b := b || jsonb_build_object('code', 'ledger_reconcile_pending', 'count', n); end if;
  return jsonb_build_object('blockers', b, 'can_unlink', jsonb_array_length(b) = 0, 'account', acc);
end $$;

create or replace function public.connect_unlink(p_shop uuid, p_request uuid, p_confirm text, p_actor uuid, p_role text, p_live boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.privacy_requests; chk jsonb; acc text; owner uuid;
begin
  select owner_id into owner from public.shops where id = p_shop for update;
  execute format('select %I from public.shops where id = $1', case when p_live then 'stripe_live_connect_account_id' else 'stripe_connect_account_id' end) into acc using p_shop;
  if acc is null then raise exception 'not_found'; end if;
  select * into r from public.privacy_requests where id = p_request for update;
  if not found or r.subject_id is distinct from owner or r.kind <> 'erasure' then raise exception 'not_found'; end if;
  if r.status in ('completed', 'rejected') then raise exception 'request_closed'; end if;
  if r.identity_verified_at is null then raise exception 'identity_not_verified'; end if;
  if p_confirm is distinct from 'UNLINK:' || left(p_shop::text, 8) then raise exception 'confirmation_required'; end if;
  chk := public.connect_unlink_check(p_shop, p_live);
  if not (chk->>'can_unlink')::boolean then raise exception 'unlink_blocked'; end if;
  insert into public.connect_link_archive(shop_id, account_id, live, request_id, closed_by) values (p_shop, acc, p_live, p_request, p_actor);
  if p_live then update public.shops set stripe_live_connect_account_id = null, stripe_live_connect_onboarded = false, stripe_live_connect_charges_enabled = false, stripe_live_connect_payouts_enabled = false where id = p_shop;
  else update public.shops set stripe_connect_account_id = null, stripe_connect_onboarded = false, stripe_connect_charges_enabled = false, stripe_connect_payouts_enabled = false where id = p_shop; end if;
  update public.seller_profiles set stripe_state = 'not_connected', stripe_entity_type = null, stripe_type_review = false, stripe_state_changed_at = now() where shop_id = p_shop;
  perform public.audit_record(p_actor, p_role, 'connect.unlink', 'shop', p_shop::text, 'ok', jsonb_build_object('request', p_request::text));
  return jsonb_build_object('owner_id', owner);
end $$;

-- ===== G2: recipients of a marketing broadcast are exactly the people whose LATEST marketing_email decision is "granted" (no rule switch involved)
create or replace function public.marketing_recipients() returns table(user_id uuid, email text)
language sql stable security definer set search_path = public as $$
  select p.id, p.email from public.profiles p
  where p.email is not null and not coalesce(p.is_deactivated, false) and public.marketing_opted_in(p.id)
$$;
delete from public.legal_rules where key = 'marketing_consent';

revoke all on function public.seller_stripe_sync(uuid, text, text), public.connect_unlink_check(uuid, boolean), public.connect_unlink(uuid, uuid, text, uuid, text, boolean),
  public.marketing_recipients() from public, anon, authenticated;
grant execute on function public.seller_stripe_sync(uuid, text, text), public.connect_unlink_check(uuid, boolean), public.connect_unlink(uuid, uuid, text, uuid, text, boolean),
  public.marketing_recipients() to service_role;
commit;
