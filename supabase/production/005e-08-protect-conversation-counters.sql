-- Mission 005E: Production release SQL 08 of 09 (counter protection). NOT APPLIED. Run only after the release approval.
-- Body = supabase/migrations/023_protect_conversation_counters.sql verbatim, wrapped with the Production guards used by 004c-05..17.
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
  -- no extra prerequisites
end $$;

-- Migration 023 (Mission 005D): participants cannot manipulate unread counters.
-- Applied to the Sandbox project only; not applied to Production. Review before any Production run.
-- The "Participants can update conversations" policy lets either participant update any column, so a buyer could
-- zero the seller's notification counter or inflate it. For API roles (authenticated/anon) this trigger allows only:
--   * the buyer to set buyer_unread to 0, the shop owner to set seller_unread to 0 (opening a conversation);
--   * new conversations that start with both counters at 0.
-- Increments happen only in bump_conversation_unread() (SECURITY DEFINER, runs as the owner), which this guard
-- does not restrict because current_user is then not an API role.
-- SECURITY INVOKER on purpose: current_user is the caller's role.

create or replace function public.protect_conversation_counters()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if coalesce(new.buyer_unread, 0) <> 0 or coalesce(new.seller_unread, 0) <> 0 then
      raise exception 'Unread counters are maintained by the platform' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.buyer_unread is distinct from old.buyer_unread then
    if new.buyer_unread <> 0 or auth.uid() is distinct from old.buyer_id then
      raise exception 'Unread counters are maintained by the platform' using errcode = '42501';
    end if;
  end if;

  if new.seller_unread is distinct from old.seller_unread then
    if new.seller_unread <> 0 or not exists (
      select 1 from public.shops s where s.id = old.shop_id and s.owner_id = auth.uid()
    ) then
      raise exception 'Unread counters are maintained by the platform' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

-- Trigger functions need no EXECUTE for API roles (it is checked at CREATE TRIGGER only). Production default privileges
-- would otherwise grant it to anon/authenticated, so remove it explicitly (same as guard_listing_entitlements).
revoke all on function public.protect_conversation_counters() from public, anon, authenticated;

drop trigger if exists protect_conversation_counters on public.conversations;
create trigger protect_conversation_counters
  before insert or update on public.conversations
  for each row execute function public.protect_conversation_counters();

do $$
begin
  if not (exists(select 1 from pg_trigger where tgname='protect_conversation_counters' and tgrelid='public.conversations'::regclass) and not has_function_privilege('authenticated','public.protect_conversation_counters()','EXECUTE')) then
    raise exception 'Post-check failed: counter protection trigger installed';
  end if;
end $$;
notify pgrst,'reload schema';
commit;
