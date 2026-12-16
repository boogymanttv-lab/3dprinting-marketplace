-- Mission 005E: Production release SQL 09 of 09 (categories RLS). NOT APPLIED. Run only after the release approval.
-- Body = supabase/migrations/(new, 005E) verbatim, wrapped with the Production guards used by 004c-05..17.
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
  if to_regclass('public.categories') is null then raise exception 'categories missing'; end if;
end $$;

-- Pre-existing Production defect found in 005E: public.categories has RLS DISABLED while anon/authenticated hold
-- INSERT/UPDATE/DELETE, so anyone with the public anon key could edit or delete the catalogue categories.
-- The read policy "Categories are viewable by everyone" already exists; enabling RLS activates it (reads keep working).
-- The application never writes categories through API roles (verified: no insert/update/delete on categories in src).
alter table public.categories enable row level security;
revoke insert, update, delete, truncate on public.categories from anon, authenticated;

do $$
begin
  if not ((select relrowsecurity from pg_class where oid='public.categories'::regclass) and not has_table_privilege('anon','public.categories','INSERT') and not has_table_privilege('anon','public.categories','DELETE') and has_table_privilege('anon','public.categories','SELECT') and exists(select 1 from pg_policy where polrelid='public.categories'::regclass and polcmd='r')) then
    raise exception 'Post-check failed: categories RLS on, public read-only';
  end if;
end $$;
notify pgrst,'reload schema';
commit;
