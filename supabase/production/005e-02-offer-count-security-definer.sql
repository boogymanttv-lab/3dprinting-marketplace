-- Mission 005E: Production release SQL 02 of 09 (offer count). NOT APPLIED. Run only after the release approval.
-- Body = supabase/migrations/017_offer_count_security_definer.sql verbatim, wrapped with the Production guards used by 004c-05..17.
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
  if not (to_regclass('public.request_offers') is not null and exists(select 1 from pg_trigger where tgname='on_offer_created' and tgrelid='public.request_offers'::regclass)) then raise exception 'Missing prerequisite objects for offer count'; end if;
end $$;

-- Migration 017 (Mission 005C): requests.offer_count maintained by a SECURITY DEFINER trigger.
-- Applied to the Sandbox project only; not applied to Production. Review before any Production run.
-- Problem: requests.offer_count is maintained by trigger increment_request_offer_count()
-- (migration 007), which is SECURITY INVOKER. When a maker inserts an offer, RLS on
-- public.requests ("Buyers can update their own requests") blocks the maker's UPDATE,
-- so offer_count stays 0 although the offer exists.
--
-- Fix: a SECURITY DEFINER trigger function with a fixed empty search_path and fully
-- qualified names, not executable by API roles, covering INSERT and DELETE.
-- Increment/decrement (not recount) is used on purpose: under READ COMMITTED the UPDATE
-- re-reads the row after waiting for a concurrent writer's lock, so parallel offers add up
-- correctly, whereas a recount subquery could use a stale snapshot.
-- RLS policies are NOT changed; the function only touches offer_count/updated_at.

create or replace function public.sync_request_offer_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.requests
       set offer_count = offer_count + 1, updated_at = now()
     where id = new.request_id;
    return new;
  elsif tg_op = 'DELETE' then
    update public.requests
       set offer_count = greatest(offer_count - 1, 0), updated_at = now()
     where id = old.request_id;
    return old;
  end if;
  return null;
end;
$$;

-- Trigger functions need no EXECUTE grant to fire; keep API roles from calling it directly.
revoke all on function public.sync_request_offer_count() from public, anon, authenticated;

drop trigger if exists on_offer_created on public.request_offers;
drop trigger if exists on_offer_changed on public.request_offers;
create trigger on_offer_changed
  after insert or delete on public.request_offers
  for each row execute function public.sync_request_offer_count();

-- One-time repair of existing rows (review the count first with the SELECT below).
-- select r.id, r.offer_count, count(o.id) as real from public.requests r
--   left join public.request_offers o on o.request_id = r.id group by r.id having r.offer_count <> count(o.id);
update public.requests r
   set offer_count = c.n
  from (select r2.id, count(o.id)::int as n
          from public.requests r2 left join public.request_offers o on o.request_id = r2.id
         group by r2.id) c
 where c.id = r.id and r.offer_count <> c.n;

-- Rollback: drop trigger on_offer_changed on public.request_offers;
--           drop function public.sync_request_offer_count();
--           (then re-create on_offer_created with increment_request_offer_count() from migration 007)

do $$
begin
  if not (exists(select 1 from pg_trigger where tgname='on_offer_changed' and tgrelid='public.request_offers'::regclass) and not exists(select 1 from pg_trigger where tgname='on_offer_created' and tgrelid='public.request_offers'::regclass) and not has_function_privilege('anon','public.sync_request_offer_count()','EXECUTE') and not has_function_privilege('authenticated','public.sync_request_offer_count()','EXECUTE') and not exists(select 1 from public.requests r where r.offer_count <> (select count(*) from public.request_offers o where o.request_id=r.id))) then
    raise exception 'Post-check failed: offer count trigger replaced and counts consistent';
  end if;
end $$;
notify pgrst,'reload schema';
commit;
