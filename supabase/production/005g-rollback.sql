-- Mission 005G: NON-DESTRUCTIVE rollback of Production SQL 005g-01..03. NOT APPLIED. Use only on the owner's explicit decision.
-- Normally NOT needed: before the grace period starts the 005g functions change no right (every shop keeps its present limit), and a code rollback
-- (`vercel promote <old deployment>`) is compatible with the additive schema. This file puts back the ORIGINAL listing-limit trigger of 004c-01 and
-- removes only the new functions and the guard trigger.
--
-- Hard rules of this file (after release the tables below may hold real data):
--   * NO DROP TABLE, NO DELETE, NO TRUNCATE: plan_transition, plan_transition_choices, plan_notifications and the columns listings.hidden_reason /
--     hidden_at stay with their data (the audit trail of what was announced, chosen and hidden).
--   * The catalog rows (plans.build, billing_live_offers.build) and the widened checkout constraint stay: unused rows are harmless and removing
--     them could break a checkout that already references them.
--   * Listings that were hidden by the limit are NOT re-activated here: that would silently exceed the limits that were announced.
--     Re-activate them per shop with plan_transition_reactivate(...) BEFORE running this file, or with an explicit decision afterwards.
begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    or to_regclass('public.billing_sandbox') is not null then
    raise exception 'Expected the verified Production project';
  end if;
end $$;

-- 03 delivery
drop function if exists public.claim_plan_notifications(integer, timestamptz);
drop function if exists public.finish_plan_notification(uuid, uuid, text, text, timestamptz);

-- 02 guard of the hidden-state marker
drop trigger if exists guard_listing_hidden_state on public.listings;
drop function if exists public.guard_listing_hidden_state();

-- 02 the original listing-limit trigger (004c-01): enforced only for shops enrolled in a live offer
create or replace function public.enforce_live_listing_limit() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare cap integer; enrolled boolean;
begin
  if new.is_request_order or not new.is_active then return new; end if;
  if tg_op='UPDATE' and old.is_active and not old.is_request_order and old.shop_id=new.shop_id then return new; end if;
  select billing_live_plan_id is not null into enrolled from public.shops where id=new.shop_id for update;
  if not enrolled then return new; end if;
  select max_listings into strict cap from public.live_listing_cap(new.shop_id);
  if cap is not null and (select count(*) from public.listings where shop_id=new.shop_id
    and is_active and not is_request_order and id<>new.id)>=cap then
    raise exception 'Достигнат е лимитът за активни обяви.';
  end if;
  return new;
end $$;
revoke all on function public.enforce_live_listing_limit() from public,anon,authenticated;

-- 02 transition and limit functions
drop function if exists public.my_listing_limits();
drop function if exists public.plan_notifications_schedule(timestamptz);
drop function if exists public.plan_transition_start(uuid, integer);
drop function if exists public.plan_transition_reactivate(uuid);
drop function if exists public.plan_transition_apply_all();
drop function if exists public.plan_transition_apply(uuid);
drop function if exists public.plan_transition_choose(uuid, uuid[]);
drop function if exists public.plan_transition_preview(uuid);
drop function if exists public.plan_notify(uuid, text, text, jsonb);
drop function if exists public.shop_current_cap(uuid);
drop function if exists public.shop_future_cap(uuid);
drop function if exists public.plan_transition_phase();
notify pgrst,'reload schema';
commit;
