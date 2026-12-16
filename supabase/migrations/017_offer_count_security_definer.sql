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
