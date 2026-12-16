-- Mission 005E: Production release SQL 05 of 09 (order status notifications). NOT APPLIED. Run only after the release approval.
-- Body = supabase/migrations/020_order_status_notifications.sql verbatim, wrapped with the Production guards used by 004c-05..17.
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
  if not (to_regclass('public.orders') is not null) then raise exception 'Missing prerequisite objects for order status notifications'; end if;
end $$;

-- Migration 020 (Mission 005D): buyer notifications for important order status changes.
-- Applied to the Sandbox project only; not applied to Production. Review before any Production run.
-- One row per (order, status): the unique key makes a repeated update or a retry idempotent, so a status
-- is never announced twice. Rows are written only by the trigger (SECURITY DEFINER); the buyer can read
-- his own rows and set read_at, nothing else.

create table if not exists public.order_status_notifications (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references public.orders(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  status       text not null check (status in ('accepted', 'processing', 'shipped', 'completed', 'cancelled')),
  created_at   timestamptz not null default now(),
  read_at      timestamptz,
  unique (order_id, status)
);
create index if not exists order_status_notifications_unread_idx
  on public.order_status_notifications (recipient_id) where read_at is null;

alter table public.order_status_notifications enable row level security;

drop policy if exists "Buyers read own status notifications" on public.order_status_notifications;
create policy "Buyers read own status notifications" on public.order_status_notifications
  for select to authenticated using (recipient_id = auth.uid());

drop policy if exists "Buyers mark own status notifications read" on public.order_status_notifications;
create policy "Buyers mark own status notifications read" on public.order_status_notifications
  for update to authenticated using (recipient_id = auth.uid()) with check (recipient_id = auth.uid());

revoke all on public.order_status_notifications from anon, authenticated;
grant select on public.order_status_notifications to authenticated;
grant update (read_at) on public.order_status_notifications to authenticated;

create or replace function public.notify_buyer_order_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status
     and new.status::text in ('accepted', 'processing', 'shipped', 'completed', 'cancelled')
     and new.buyer_id is not null then
    insert into public.order_status_notifications (order_id, recipient_id, status)
    values (new.id, new.buyer_id, new.status::text)
    on conflict (order_id, status) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function public.notify_buyer_order_status() from public, anon, authenticated;

drop trigger if exists on_order_status_notify_buyer on public.orders;
create trigger on_order_status_notify_buyer
  after update of status on public.orders
  for each row execute function public.notify_buyer_order_status();

do $$
begin
  if not (to_regclass('public.order_status_notifications') is not null and (select relrowsecurity from pg_class where oid='public.order_status_notifications'::regclass) and exists(select 1 from pg_trigger where tgname='on_order_status_notify_buyer' and tgrelid='public.orders'::regclass) and not has_table_privilege('authenticated','public.order_status_notifications','INSERT') and not has_table_privilege('anon','public.order_status_notifications','SELECT')) then
    raise exception 'Post-check failed: notification table with RLS, read/mark-read only';
  end if;
end $$;
notify pgrst,'reload schema';
commit;
