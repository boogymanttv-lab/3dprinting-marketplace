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


-- Only after the callers use the own-profile RPC and scoped service queries.
do $$
declare
  column_grant record;
begin
  if to_regprocedure('public.read_own_profile_settings()') is null then
    raise exception 'Install the own-profile reader first';
  end if;
  revoke select on public.profiles from public,anon,authenticated;
  for column_grant in
    select a.attname from pg_attribute a
    where a.attrelid='public.profiles'::regclass and a.attnum>0 and not a.attisdropped and a.attacl is not null
  loop
    execute format('revoke select (%I) on public.profiles from public,anon,authenticated',column_grant.attname);
  end loop;
  grant select (id,full_name,avatar_url,city,created_at) on public.profiles to anon,authenticated;
  if has_column_privilege('anon','public.profiles','email','SELECT')
    or has_column_privilege('authenticated','public.profiles','phone','SELECT')
    or has_column_privilege('authenticated','public.profiles','role','SELECT')
    or not has_table_privilege('service_role','public.profiles','SELECT') then
    raise exception 'Unexpected profile select grants';
  end if;
end $$;
notify pgrst,'reload schema';
commit;
