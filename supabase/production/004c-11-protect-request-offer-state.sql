-- Prepared follow-up only; requires separate Production approval.
begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    or to_regclass('public.billing_sandbox') is not null then
    raise exception 'Expected verified Production';
  end if;
end $$;

create function public.guard_request_marketplace_state() returns trigger
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
begin
  if current_user not in ('authenticated','anon') then return new; end if;
  if tg_table_name='requests' then
    if tg_op='INSERT' then
      if new.status is distinct from 'open' or new.accepted_offer_id is not null then
        raise exception 'Protected request state' using errcode='42501';
      end if;
    elsif new.id is distinct from old.id or new.buyer_id is distinct from old.buyer_id
       or new.status is distinct from old.status or new.accepted_offer_id is distinct from old.accepted_offer_id then
      raise exception 'Protected request state' using errcode='42501';
    end if;
  else
    if tg_op='INSERT' then
      if new.status is distinct from 'pending' or new.listing_id is not null or not exists (
        select 1 from public.requests r where r.id=new.request_id and r.status='open'
          and r.buyer_id is distinct from auth.uid()
      ) then
        raise exception 'Protected offer state' using errcode='42501';
      end if;
    elsif old.status is distinct from 'pending' or new.id is distinct from old.id
       or new.request_id is distinct from old.request_id or new.shop_id is distinct from old.shop_id
       or new.status is distinct from old.status or new.listing_id is distinct from old.listing_id then
      raise exception 'Protected offer state' using errcode='42501';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.guard_request_marketplace_state() from public,anon,authenticated;
create trigger guard_request_marketplace_state before insert or update on public.requests
  for each row execute function public.guard_request_marketplace_state();
create trigger guard_request_marketplace_state before insert or update on public.request_offers
  for each row execute function public.guard_request_marketplace_state();
commit;
