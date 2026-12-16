-- Mission 005E: Production release SQL 06 of 09 (shop badges). NOT APPLIED. Run only after the release approval.
-- Body = supabase/migrations/021_shop_trust_badges.sql verbatim, wrapped with the Production guards used by 004c-05..17.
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
  if not (to_regclass('public.shops') is not null) then raise exception 'Missing prerequisite objects for shop badges'; end if;
end $$;

-- Migration 021 (Mission 005D): administrative trust badges for shops.
-- Applied to the Sandbox project only; not applied to Production. Review before any Production run.
-- verified_at / top_at are set only by the administration (service role). A shop owner can read them but
-- any attempt to change them through the API is rejected, so a badge can never be self-assigned or bought
-- through a plan. "New" is derived from created_at; "Verified" is set ONLY by the administration (verified_at) after the
-- documented criteria. An active Stripe Connect account never grants it. No data migration is needed.

alter table public.shops
  add column if not exists verified_at timestamptz,
  add column if not exists top_at timestamptz;

create or replace function public.protect_shop_badges()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- SECURITY INVOKER on purpose: current_user is the caller's role (authenticated/anon for API requests).
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.verified_at is not null or new.top_at is not null then
      raise exception 'Shop badges are assigned by the administration only' using errcode = '42501';
    end if;
  elsif new.verified_at is distinct from old.verified_at or new.top_at is distinct from old.top_at then
    raise exception 'Shop badges are assigned by the administration only' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.protect_shop_badges() from public, anon, authenticated;

drop trigger if exists protect_shop_badges on public.shops;
create trigger protect_shop_badges
  before insert or update on public.shops
  for each row execute function public.protect_shop_badges();

do $$
begin
  if not ((select count(*) from information_schema.columns where table_schema='public' and table_name='shops' and column_name in ('verified_at','top_at'))=2 and exists(select 1 from pg_trigger where tgname='protect_shop_badges' and tgrelid='public.shops'::regclass) and not exists(select 1 from public.shops where verified_at is not null or top_at is not null)) then
    raise exception 'Post-check failed: badge columns present, empty, protected';
  end if;
end $$;
notify pgrst,'reload schema';
commit;
