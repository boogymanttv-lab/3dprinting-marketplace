begin;
do $$
begin
  if not exists (select from public.billing_sandbox where singleton and
      (supabase_project_ref is null or supabase_project_ref='hyhystfcjefqafteuhlo')) then
    raise exception 'Unexpected Sandbox database';
  end if;
end $$;

create table public.order_notifications (
  order_id uuid references public.orders(id) on delete cascade not null,
  recipient_id uuid references public.profiles(id) on delete cascade not null,
  audience text not null check (audience in ('buyer','seller')),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  -- One durable email job per payment recipient. The Sandbox leaves it queued.
  email_sent_at timestamptz,
  primary key (order_id, audience)
);
create index order_notifications_inbox on public.order_notifications(recipient_id,created_at desc);
alter table public.order_notifications enable row level security;
create policy order_notifications_read on public.order_notifications for select to authenticated
  using (recipient_id=auth.uid());
create policy order_notifications_mark on public.order_notifications for update to authenticated
  using (recipient_id=auth.uid()) with check (recipient_id=auth.uid());
revoke all on public.order_notifications from public,anon,authenticated,service_role;
grant select(order_id,recipient_id,audience,created_at,read_at),update(read_at)
  on public.order_notifications to authenticated;
grant select,update(email_sent_at) on public.order_notifications to service_role;

create function public.note_paid_order() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.payment_method='card' and new.stripe_payment_intent_id is not null then
    insert into public.order_notifications(order_id,recipient_id,audience)
      values(new.id,new.buyer_id,'buyer'),
            (new.id,(select owner_id from public.shops where id=new.shop_id),'seller')
      on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function public.note_paid_order() from public,anon,authenticated;
create trigger note_paid_order after insert on public.orders
  for each row execute function public.note_paid_order();

insert into public.order_notifications(order_id,recipient_id,audience,created_at)
  select o.id, n.recipient_id,n.audience,o.created_at
  from public.orders o join public.shops s on s.id=o.shop_id
  join public.billing_checkouts b on b.intent=o.stripe_payment_intent_id and b.shop_id=o.shop_id
    and b.user_id=o.buyer_id and b.state='paid' and b.kind='order_payment'
  cross join lateral (values(o.buyer_id,'buyer'),(s.owner_id,'seller')) n(recipient_id,audience)
  where o.payment_method='card' on conflict do nothing;

alter table public.orders add column offline_attempt uuid;
alter table public.orders add column offline_request_hash text;
create unique index orders_offline_attempt_once on public.orders(buyer_id,offline_attempt)
  where offline_attempt is not null;

create function public.create_offline_order_once(p_order jsonb,p_items jsonb,p_attempt uuid,p_hash text)
returns public.orders language plpgsql set search_path=public,pg_temp as $$
declare buyer uuid := (p_order->>'buyer_id')::uuid;
declare result public.orders;
begin
  if buyer is null or p_attempt is null or p_hash is null or p_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid checkout attempt' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(buyer::text||':'||p_attempt::text,0));
  select * into result from public.orders where buyer_id=buyer and offline_attempt=p_attempt;
  if found then
    if result.offline_request_hash<>p_hash then
      raise exception 'Attempt belongs to another request' using errcode='22023';
    end if;
    return result;
  end if;
  result:=public.create_offline_order(p_order,p_items);
  update public.orders set offline_attempt=p_attempt,offline_request_hash=p_hash where id=result.id returning * into result;
  return result;
end $$;
revoke all on function public.create_offline_order_once(jsonb,jsonb,uuid,text) from public,anon,authenticated;
grant execute on function public.create_offline_order_once(jsonb,jsonb,uuid,text) to service_role;
notify pgrst,'reload schema';
commit;
