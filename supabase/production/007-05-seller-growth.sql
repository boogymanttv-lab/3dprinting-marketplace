begin;
create function public.growth_seller_metrics(p_shop uuid, p_days integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare lo timestamptz; result jsonb;
begin
  if p_days not in (7,30,90) then raise invalid_parameter_value; end if;
  lo := (((now() at time zone 'utc')::date - (p_days-1))::timestamp at time zone 'utc');
  select jsonb_build_object(
    'shop_views',coalesce((select sum(views) from public.growth_daily_views where shop_id=p_shop and listing_id is null and day>=(lo at time zone 'utc')::date),0),
    'listing_views',coalesce((select sum(views) from public.growth_daily_views where shop_id=p_shop and listing_id is not null and day>=(lo at time zone 'utc')::date),0),
    'orders',(select count(*) from public.orders where shop_id=p_shop and created_at>=lo),
    'completed',(select count(*) from public.orders where shop_id=p_shop and status::text='completed' and completed_at>=lo),
    'offers',(select count(*) from public.request_offers where shop_id=p_shop and created_at>=lo),
    'accepted',(select count(*) from public.request_offers where shop_id=p_shop and created_at>=lo and status::text='accepted'),
    'ad_impressions',coalesce((select sum(d.impressions) from public.ad_daily_stats d join public.ad_campaigns c on c.id=d.campaign_id where c.shop_id=p_shop and d.day>=(lo at time zone 'utc')::date),0),
    'ad_clicks',coalesce((select sum(d.clicks) from public.ad_daily_stats d join public.ad_campaigns c on c.id=d.campaign_id where c.shop_id=p_shop and d.day>=(lo at time zone 'utc')::date),0),
    'top',coalesce((select jsonb_agg(to_jsonb(t)) from (
      select l.id,l.title,sum(v.views) views from public.growth_daily_views v join public.listings l on l.id=v.listing_id
      where v.shop_id=p_shop and v.day>=(lo at time zone 'utc')::date
      group by l.id,l.title order by sum(v.views) desc limit 5) t),'[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke all on function public.growth_seller_metrics(uuid,integer) from public, anon, authenticated;
grant execute on function public.growth_seller_metrics(uuid,integer) to service_role;
commit;
