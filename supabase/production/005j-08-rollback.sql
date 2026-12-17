-- Rollback of the 005j-08 contract step: browser roles can read `shops` again exactly as before (table-level SELECT; RLS still decides the rows).
-- No data is touched. Safe to run at any time and idempotent.
begin;
grant select on public.shops to anon, authenticated;
notify pgrst, 'reload schema';
commit;
