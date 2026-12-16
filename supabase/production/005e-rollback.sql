-- Mission 005E: NON-DESTRUCTIVE rollback of Production SQL 005e-01..08. NOT APPLIED. Use only on the owner's explicit decision.
-- Normally NOT needed: the schema is additive and compatible with the previous code, so a code rollback (`vercel promote <old deployment>`)
-- is enough. This file only removes triggers/functions that behave differently from the old schema, one block per migration.
--
-- Hard rules of this file (after release the tables below may hold real data):
--   * NO DROP TABLE, NO DELETE, NO TRUNCATE: blog_posts, order_status_notifications, ad_campaigns, ad_daily_stats,
--     the columns shops.verified_at / shops.top_at and the storage bucket 'ad-images' all stay with their data.
--   * 005e-09 (categories RLS) is deliberately NOT reverted: its rollback would give anonymous visitors write access
--     to the catalogue categories again. If categories ever need to be written, use the service role.
begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm' then
    raise exception 'Expected the verified Production project';
  end if;
end $$;

-- 08 counter protection
drop trigger if exists protect_conversation_counters on public.conversations;
drop function if exists public.protect_conversation_counters();

-- 07 own ads: stop recording events (tables, campaigns and statistics stay)
drop function if exists public.record_ad_event(uuid, text);

-- 06 badges: remove only the guard (columns and values stay)
drop trigger if exists protect_shop_badges on public.shops;
drop function if exists public.protect_shop_badges();

-- 05 order status notifications: stop creating new ones (the table and its rows stay)
drop trigger if exists on_order_status_notify_buyer on public.orders;
drop function if exists public.notify_buyer_order_status();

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

do $$
begin
  if not exists (select 1 from pg_class where oid = 'public.blog_posts'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.categories'::regclass)
     or has_table_privilege('anon','public.categories','INSERT') then
    raise exception 'Rollback must keep blog_posts and the categories protection';
  end if;
end $$;
notify pgrst,'reload schema';
commit;
