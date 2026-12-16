-- Mission 005F: Production SQL 01 (listing archive marker). NOT APPLIED. Run only after the owner's explicit approval.
-- Additive and compatible with the previous code: one nullable column, no data change, no RLS/trigger/FK change.
-- Why: "archived by the seller" and "returned by a moderator" were both just is_active=false (+ moderation_status='flagged'),
-- so archiving a flagged listing left it in "За редакция". archived_at records the seller's archive without touching
-- the moderation columns, so the moderation history and the guard against re-publishing a flagged listing stay as they are.
begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    or to_regclass('public.billing_sandbox') is not null then
    raise exception 'Expected the verified Production project';
  end if;
  if to_regclass('public.listings') is null then raise exception 'Missing prerequisite: public.listings'; end if;
end $$;

alter table public.listings add column if not exists archived_at timestamptz;
comment on column public.listings.archived_at is 'Set when the seller archives the listing (hidden, history kept). Independent of moderation_status.';

do $$
begin
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='listings' and column_name='archived_at' and data_type='timestamp with time zone') then
    raise exception 'Post-check failed: listings.archived_at';
  end if;
end $$;
notify pgrst,'reload schema';
commit;
-- Rollback (only on an explicit decision; the column is harmless to leave): alter table public.listings drop column archived_at;
