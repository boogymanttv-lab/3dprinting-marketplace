-- Aggregate operational metrics only. No private records are returned.
begin;
create function public.growth_admin_metrics(p_days integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if p_days not in (7,30,90) then raise invalid_parameter_value; end if;
  with periods as (
    select n, now() - make_interval(days => p_days * (n+1)) as lo,
      now() - make_interval(days => p_days*n) as hi from generate_series(0,1) n
  ), metrics as (
    select p.n, jsonb_build_object(
      'registrations',(select count(*) from auth.users u where u.created_at>=p.lo and u.created_at<p.hi),
      'buyers',(select count(*) from (select buyer_id from public.orders where created_at>=p.lo and created_at<p.hi
        union select buyer_id from public.requests where created_at>=p.lo and created_at<p.hi) x where buyer_id is not null),
      'sellers',(select count(*) from (select s.owner_id from public.orders o join public.shops s on s.id=o.shop_id
        where o.created_at>=p.lo and o.created_at<p.hi union select s.owner_id from public.request_offers o
        join public.shops s on s.id=o.shop_id where o.created_at>=p.lo and o.created_at<p.hi) x where owner_id is not null),
      'shops',(select count(*) from public.shops where created_at>=p.lo and created_at<p.hi),
      'listings',(select count(*) from public.listings where created_at>=p.lo and created_at<p.hi and not coalesce(is_request_order,false)),
      'requests',(select count(*) from public.requests where created_at>=p.lo and created_at<p.hi),
      'offers',(select count(*) from public.request_offers where created_at>=p.lo and created_at<p.hi),
      'accepted',(select count(*) from public.request_offers where created_at>=p.lo and created_at<p.hi and status::text='accepted'),
      'response_hours',(select avg(extract(epoch from (first_offer.at-r.created_at))/3600)
        from public.requests r join lateral (select min(o.created_at) at from public.request_offers o where o.request_id=r.id) first_offer on true
        where r.created_at>=p.lo and r.created_at<p.hi and first_offer.at>=r.created_at),
      'completed',(select count(*) from public.orders where status::text='completed' and completed_at>=p.lo and completed_at<p.hi),
      'repeat_buyers',(select count(distinct o.buyer_id) from public.orders o where o.status::text='completed'
        and o.completed_at>=p.lo and o.completed_at<p.hi and exists(select 1 from public.orders prev where prev.buyer_id=o.buyer_id
        and prev.status::text='completed' and prev.completed_at<o.completed_at)),
      'orders_cod',(select count(*) from public.orders where created_at>=p.lo and created_at<p.hi and payment_method::text='cod'),
      'orders_onsite',(select count(*) from public.orders where created_at>=p.lo and created_at<p.hi and payment_method::text='in_person'),
      'orders_card_unverified',(select count(*) from public.orders where created_at>=p.lo and created_at<p.hi and payment_method::text='card'),
      'request_conversion',(select count(*) from public.requests where created_at>=p.lo and created_at<p.hi and accepted_offer_id is not null),
      'ledger_gmv_eur_cents',(select coalesce(sum(charge_cents),0) from public.commission_charges where lower(currency)='eur' and created_at>=p.lo and created_at<p.hi),
      'ledger_refunds_eur_cents',(select coalesce(sum(refunded_cents),0) from public.commission_charges where lower(currency)='eur' and created_at>=p.lo and created_at<p.hi),
      'ledger_commission_eur_cents',(select coalesce(sum(commission_cents-credited_cents),0) from public.commission_charges where lower(currency)='eur' and created_at>=p.lo and created_at<p.hi),
      'issued_net_eur_cents',(select coalesce(sum(net_cents),0)
        from public.billing_documents where status='issued' and lower(currency)='eur' and issued_at>=p.lo and issued_at<p.hi)
    ) v from periods p
  ) select jsonb_object_agg(n::text,v) into result from metrics;
  return result;
end $$;
revoke all on function public.growth_admin_metrics(integer) from public, anon, authenticated;
grant execute on function public.growth_admin_metrics(integer) to service_role;
commit;
