-- Mission 005E: Production release SQL 03 of 09 (listing moderation). NOT APPLIED. Run only after the release approval.
-- Body = supabase/migrations/018_protect_listing_moderation.sql verbatim, wrapped with the Production guards used by 004c-05..17.
-- Run: scripts/production-migrate.ps1 (sets printingbg.supabase_project_ref), one file at a time, in numeric order.
begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    or to_regclass('public.billing_sandbox') is not null then
    raise exception 'Expected the verified Production project';
  end if;
  if not (to_regclass('public.listings') is not null and exists(select 1 from information_schema.columns where table_schema='public' and table_name='listings' and column_name='moderation_status')) then raise exception 'Missing prerequisite objects for listing moderation'; end if;
end $$;

-- Migration 018 (Mission 005C): shop owners cannot bypass moderation with direct API calls.
-- Applied to the Sandbox project only; not applied to Production.
--
-- Before: the owner's "ALL" RLS policy on public.listings let the owner write moderation_status,
-- moderation_note, flagged_by, flagged_at and is_active directly, so a moderator's flag could be cleared
-- (and the listing re-activated) with one PostgREST call.
--
-- Now (same pattern as guard_listing_entitlements): for the API roles authenticated/anon,
--   * moderation_status / moderation_note / flagged_by / flagged_at cannot be changed by the owner at all,
--   * a flagged listing cannot be set active, and a listing cannot be INSERTed as flagged or with flag data.
-- The service role / postgres (moderator and admin routes, which check their role in the application) are
-- unaffected, so flagging and approval keep working. RLS policies are not changed or weakened.
-- The owner can still edit title, price, description, images and archive/restore an unflagged listing.

create or replace function public.guard_listing_moderation()
returns trigger
language plpgsql
set search_path = 'pg_catalog', 'pg_temp'
as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if tg_op = 'INSERT' then
    if new.moderation_status is distinct from 'active' or new.moderation_note is not null
       or new.flagged_by is not null or new.flagged_at is not null then
      raise exception 'Protected listing moderation' using errcode = '42501';
    end if;
  else
    if new.moderation_status is distinct from old.moderation_status
       or new.moderation_note is distinct from old.moderation_note
       or new.flagged_by is distinct from old.flagged_by
       or new.flagged_at is distinct from old.flagged_at then
      raise exception 'Protected listing moderation' using errcode = '42501';
    end if;
    if old.moderation_status = 'flagged' and new.is_active is true and old.is_active is distinct from true then
      raise exception 'Listing is under moderation' using errcode = '42501';
    end if;
  end if;
  return new;
end
$$;

-- Trigger functions need no EXECUTE for API roles (it is checked at CREATE TRIGGER only). Production default privileges
-- would otherwise grant it to anon/authenticated, so remove it explicitly (same as guard_listing_entitlements).
revoke all on function public.guard_listing_moderation() from public, anon, authenticated;

drop trigger if exists guard_listing_moderation on public.listings;
create trigger guard_listing_moderation
  before insert or update on public.listings
  for each row execute function public.guard_listing_moderation();

-- Rollback: drop trigger guard_listing_moderation on public.listings;
--           drop function public.guard_listing_moderation();

do $$
begin
  if not (exists(select 1 from pg_trigger where tgname='guard_listing_moderation' and tgrelid='public.listings'::regclass) and not has_function_privilege('authenticated','public.guard_listing_moderation()','EXECUTE')) then
    raise exception 'Post-check failed: moderation guard installed';
  end if;
end $$;
notify pgrst,'reload schema';
commit;
