-- Standalone guard. Preserve RLS and non-role profile edits.
begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    or to_regclass('public.billing_sandbox') is not null
    or not exists (
      select from information_schema.columns
      where table_schema='public' and table_name='profiles' and column_name='role' and data_type='text'
    ) then
    raise exception 'Expected verified Production and the existing profiles role column';
  end if;
end $$;

create function public.guard_profile_role_change() returns trigger
language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
begin
  if current_user in ('anon','authenticated') and new.role is distinct from old.role then
    raise exception 'Промяната на потребителска роля изисква администратор' using errcode = '42501';
  end if;
  return new;
end $$;

revoke execute on function public.guard_profile_role_change() from public,anon,authenticated;
create trigger guard_profile_role_change before update of role on public.profiles
  for each row execute function public.guard_profile_role_change();
notify pgrst,'reload schema';
commit;
