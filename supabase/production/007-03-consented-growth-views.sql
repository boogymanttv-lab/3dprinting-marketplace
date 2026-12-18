-- Aggregate counts only; no visitor identifiers, IP addresses or user agents are stored.
begin;
create table public.growth_daily_views (
  shop_id uuid not null references public.shops(id) on delete cascade,
  listing_id uuid references public.listings(id) on delete cascade,
  day date not null default (now() at time zone 'utc')::date,
  views bigint not null default 0 check (views >= 0),
  unique nulls not distinct(shop_id, listing_id, day)
);
alter table public.growth_daily_views enable row level security;
revoke all on public.growth_daily_views from public, anon, authenticated;
grant all on public.growth_daily_views to service_role;
create function public.growth_record_view(p_shop uuid, p_listing uuid default null) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not exists(select 1 from public.shops where id=p_shop and is_active) then return false; end if;
  if p_listing is not null then
    update public.listings set view_count=coalesce(view_count,0)+1
      where id=p_listing and shop_id=p_shop and is_active and not coalesce(is_request_order,false);
    if not found then return false; end if;
  end if;
  insert into public.growth_daily_views(shop_id,listing_id,day,views)
    values(p_shop,p_listing,(now() at time zone 'utc')::date,1)
    on conflict(shop_id,listing_id,day) do update set views=public.growth_daily_views.views+1;
  return true;
end $$;
revoke all on function public.growth_record_view(uuid,uuid) from public, anon, authenticated;
grant execute on function public.growth_record_view(uuid,uuid) to service_role;
commit;
