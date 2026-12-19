begin;
set local lock_timeout='5s';

do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
     or to_regclass('public.billing_sandbox') is not null
     or to_regclass('public.admin_account_closures') is null then
    raise exception 'Expected verified Production and 013-02 schema';
  end if;
  if exists(select 1 from pg_db_role_setting s cross join lateral unnest(s.setconfig) c
    where c like 'pgrst.db_pre_request=%' and (s.setrole=0 or s.setrole='authenticator'::regrole)
      and (s.setdatabase=0 or s.setdatabase=(select oid from pg_database where datname=current_database()))) then
    raise exception 'Existing PostgREST hook must be preserved';
  end if;
end $$;

create or replace function public.admin_account_token_check() returns void language plpgsql
set search_path=pg_catalog,public as $$
begin
  if current_user<>'authenticated' then
    return;
  end if;
  if not public.admin_account_token_allowed() then
    raise exception 'Account closed' using errcode='42501';
  end if;
end $$;

-- The anonymous request path must pass before activating the hook.
set local role anon;
select public.admin_account_token_check();
reset role;
set local role service_role;
select public.admin_account_token_check();
reset role;

alter role authenticator set pgrst.db_pre_request='public.admin_account_token_check';
notify pgrst,'reload config';
commit;
