begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$ begin
  if not exists (select from public.billing_live_configuration where singleton and
      project_ref=current_setting('printingbg.supabase_project_ref',true) and
      platform=current_setting('printingbg.live_account',true) and
      legacy_platform=current_setting('printingbg.legacy_account',true)) then
    raise exception 'Expected verified Live billing database';
  end if;
end $$;
alter table public.order_notifications
  add column email_state text not null default 'pending' check(email_state in ('pending','retry','sent','failed')),
  add column email_attempts int not null default 0,
  add column email_first_attempt_at timestamptz,
  add column email_next_attempt_at timestamptz not null default now(),
  add column email_lease uuid,
  add column email_payload jsonb,
  add column email_error text;
create index order_email_ready on public.order_notifications(email_next_attempt_at)
  where email_state in ('pending','retry');

create function public.claim_order_emails(p_limit int) returns table (
  order_id uuid,audience text,lease uuid,payload jsonb
) language sql security definer set search_path=public,pg_temp as $$
  with stale as (
    update public.order_notifications n set email_state='failed',email_error='retry_window_elapsed',email_lease=null
    where n.email_state in ('pending','retry') and n.email_next_attempt_at<=now()
      and (n.email_attempts>=6 or n.email_first_attempt_at<=now()-interval '22 hours')
  ), candidates as (
    select n.order_id,n.audience from public.order_notifications n
    where n.email_state in ('pending','retry') and n.email_next_attempt_at<=now()
      and n.email_attempts<6 and (n.email_first_attempt_at is null or n.email_first_attempt_at>now()-interval '22 hours')
    order by n.email_next_attempt_at for update skip locked limit greatest(1,least(p_limit,20))
  )
  update public.order_notifications n set
    email_lease=gen_random_uuid(),email_attempts=n.email_attempts+1,
    email_first_attempt_at=coalesce(n.email_first_attempt_at,now()),
    email_next_attempt_at=now()+interval '10 minutes',
    email_payload=coalesce(n.email_payload,jsonb_build_object(
      'to',recipient.email,'buyerName',buyer.full_name,'shopName',s.name,
      'listingTitle',o.listing_title,'total',o.total_amount,'orderId',o.id,
      'items',coalesce((select jsonb_agg(jsonb_build_object('title',i.listing_title,'price',i.listing_price,
        'quantity',i.quantity) order by i.id) from public.order_items i where i.order_id=o.id),'[]'::jsonb)
    ))
  from candidates c,public.orders o,public.shops s, public.profiles recipient,public.profiles buyer
  where n.order_id=c.order_id and n.audience=c.audience and o.id=n.order_id and s.id=o.shop_id
    and buyer.id=o.buyer_id and recipient.id=n.recipient_id
  returning n.order_id,n.audience,n.email_lease,n.email_payload
$$;

create function public.finish_order_email(p_order uuid,p_audience text,p_lease uuid,p_result text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if p_result is null or p_result not in ('sent','retry','failed') then raise exception 'Invalid result'; end if;
  update public.order_notifications n set
    email_state=case when p_result='retry' and n.email_attempts>=6 then 'failed' else p_result end,
    email_sent_at=case when p_result='sent' then now() else null end,
    email_error=case when p_result in ('retry','failed') then 'transport_failure' else null end,
    email_next_attempt_at=now()+interval '1 minute' * power(2,least(n.email_attempts,6)),
    email_lease=null
  where n.order_id=p_order and n.audience=p_audience and n.email_lease=p_lease and n.email_state in ('pending','retry');
  return found;
end $$;

revoke all on function public.claim_order_emails(int),public.finish_order_email(uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.claim_order_emails(int),public.finish_order_email(uuid,text,uuid,text) to service_role;
create function public.confirmed_card_turnover(p_shop uuid,p_owner uuid) returns table(total bigint, payments bigint)
language sql stable set search_path=public,pg_temp as $$
  select coalesce(sum(b.amount),0),count(*)
  from public.billing_checkouts b join public.shops s on s.id=b.shop_id
  where b.kind='order_payment' and b.state='paid' and s.id=p_shop and s.owner_id=p_owner
$$;
revoke all on function public.confirmed_card_turnover(uuid,uuid) from public,anon,authenticated;
grant execute on function public.confirmed_card_turnover(uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
