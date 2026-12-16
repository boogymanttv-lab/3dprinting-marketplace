-- Mission 005E: ROLLBACK of Production SQL 005e-01..09. NOT APPLIED. Use only on the owner's explicit decision.
-- Order: reverse of the forward order. Every step is independent; remove only what you need to undo.
-- Data-preserving: nothing here deletes user, shop, listing, order or financial rows.
--   * blog_posts is KEPT (the Production code on `main` already queries it; dropping it re-breaks admin/blog).
--   * shops.verified_at / shops.top_at columns are KEPT (the new code selects them). Only the protecting trigger is removed.
--   * storage bucket 'ad-images' is KEPT (Supabase blocks direct deletes in storage.*; remove it in the Dashboard if wanted).
--   * order_status_notifications and ad_* tables are dropped (new, non-financial; ad_* are empty at release).
begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm' then
    raise exception 'Expected the verified Production project';
  end if;
end $$;

-- 09 categories RLS (reopens the pre-existing hole; do this only if the catalogue stops loading)
alter table public.categories disable row level security;

-- 08 counter protection
drop trigger if exists protect_conversation_counters on public.conversations;
drop function if exists public.protect_conversation_counters();

-- 07 own ads (the tables are empty at release; if campaigns were created since, export them first)
drop function if exists public.record_ad_event(uuid, text);
drop table if exists public.ad_daily_stats;
drop table if exists public.ad_campaigns;

-- 06 badges: remove only the guard (columns stay)
drop trigger if exists protect_shop_badges on public.shops;
drop function if exists public.protect_shop_badges();

-- 05 order status notifications
drop trigger if exists on_order_status_notify_buyer on public.orders;
drop function if exists public.notify_buyer_order_status();
drop table if exists public.order_status_notifications;

-- 04 unread counters
drop trigger if exists on_message_created_unread on public.messages;
drop function if exists public.bump_conversation_unread();

-- 03 listing moderation guard
drop trigger if exists guard_listing_moderation on public.listings;
drop function if exists public.guard_listing_moderation();

-- 02 offer count: restore the original Production trigger (increment_request_offer_count() was never removed)
drop trigger if exists on_offer_changed on public.request_offers;
drop trigger if exists on_offer_created on public.request_offers;
create trigger on_offer_created after insert on public.request_offers
  for each row execute function public.increment_request_offer_count();
drop function if exists public.sync_request_offer_count();

notify pgrst,'reload schema';
commit;
