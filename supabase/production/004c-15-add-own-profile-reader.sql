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


-- Before deploying the callers. Keep the existing SELECT grants until 004c-16.
create function public.read_own_profile_settings()
returns table(full_name text,phone text,city text,role text)
language sql stable security definer set search_path=pg_catalog,pg_temp as $$
  select p.full_name,p.phone,p.city,
    case when p.is_deactivated then 'user' else p.role end
  from public.profiles p where p.id=auth.uid()
$$;
revoke execute on function public.read_own_profile_settings() from public,anon,service_role;
grant execute on function public.read_own_profile_settings() to authenticated;
notify pgrst,'reload schema';
commit;
