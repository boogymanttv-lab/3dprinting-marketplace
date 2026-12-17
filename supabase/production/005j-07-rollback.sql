-- Rollback of 005j-07 (LOCAL/SANDBOX). Only removes what 005j-07 added; shops, listings, orders, seller_type and verification_status are untouched.
-- connect_link_archive is KEPT (it is history; drop it by hand only if empty).
begin;
drop function if exists public.marketing_recipients();
drop function if exists public.connect_unlink(uuid, uuid, text, uuid, text, boolean);
drop function if exists public.connect_unlink_check(uuid, boolean);
drop function if exists public.seller_stripe_sync(uuid, text, text);
alter table public.seller_profiles drop column if exists stripe_state, drop column if exists stripe_entity_type, drop column if exists stripe_type_review,
  drop column if exists stripe_synced_at, drop column if exists stripe_state_changed_at;
commit;
