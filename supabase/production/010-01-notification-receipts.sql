-- Personal notification state, independent of source records and billing.
begin;
set local lock_timeout = '3s';
do $$ begin
  if current_setting('printingbg.supabase_project_ref', true) is distinct from 'gyzjiwuaczfjrkztwjzm' then
    raise exception 'Unexpected project';
  end if;
end $$;

create table public.notification_receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  item_key text not null check (char_length(item_key) between 1 and 160),
  hidden boolean not null default false,
  primary key (user_id, item_key)
);
alter table public.notification_receipts enable row level security;
revoke all on public.notification_receipts from public, anon, authenticated;
grant select on public.notification_receipts to authenticated;
grant select, insert, update on public.notification_receipts to service_role;
create policy notification_receipts_own_read on public.notification_receipts
  for select to authenticated using ((select auth.uid()) = user_id);
notify pgrst, 'reload schema';
commit;
