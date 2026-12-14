-- Standalone ACL repair. Server-side order completion already uses service_role.
begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    or to_regclass('public.billing_sandbox') is not null
    or not exists (
      select from pg_catalog.pg_proc p
      where p.oid = pg_catalog.to_regprocedure('public.increment_shop_sales(uuid,numeric)')
        and p.prorettype = 'void'::regtype and p.prosecdef
        and pg_catalog.pg_get_userbyid(p.proowner) = 'postgres'
    ) then
    raise exception 'Expected verified Production and the existing shop sales function';
  end if;
end $$;

revoke execute on function public.increment_shop_sales(uuid,numeric) from public,anon,authenticated;
grant execute on function public.increment_shop_sales(uuid,numeric) to service_role;
do $$
begin
  if has_function_privilege('anon','public.increment_shop_sales(uuid,numeric)','EXECUTE')
    or has_function_privilege('authenticated','public.increment_shop_sales(uuid,numeric)','EXECUTE')
    or not has_function_privilege('service_role','public.increment_shop_sales(uuid,numeric)','EXECUTE') then
    raise exception 'Unexpected shop sales grants';
  end if;
end $$;
notify pgrst,'reload schema';
commit;
