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


-- Run only after the server checkout using 004c-13 is published and verified.
do $$
declare
  column_grant record;
begin
  if to_regprocedure('public.place_verified_offline_order(jsonb,jsonb,uuid,text)') is null then
    raise exception 'The server checkout writer must be installed first';
  end if;
  revoke insert on public.orders,public.order_items from public,anon,authenticated;
  for column_grant in
    select n.nspname,c.relname,a.attname from pg_class c join pg_namespace n on n.oid=c.relnamespace
      join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
      where n.nspname='public' and c.relname in ('orders','order_items') and a.attacl is not null
  loop
    execute format('revoke insert (%I) on %I.%I from public, anon, authenticated',
      column_grant.attname,column_grant.nspname,column_grant.relname);
  end loop;
  if has_any_column_privilege('authenticated','public.orders','INSERT')
    or has_any_column_privilege('authenticated','public.order_items','INSERT')
    or has_any_column_privilege('anon','public.orders','INSERT')
    or has_any_column_privilege('anon','public.order_items','INSERT')
    or not has_table_privilege('service_role','public.orders','INSERT')
    or not has_table_privilege('service_role','public.order_items','INSERT') then
    raise exception 'Unexpected checkout grants';
  end if;
end $$;
notify pgrst,'reload schema';
commit;
