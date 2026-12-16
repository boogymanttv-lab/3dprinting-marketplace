-- Mission 005J Phase 1b: withdraw shops.owner_id from the browser roles WITHOUT changing who may do what.
-- Every RLS policy and invoker function that read shops.owner_id as the calling user is rewritten to the SECURITY DEFINER helper
-- is_shop_owner() (same meaning). Aborts (nothing is changed) if any policy has an unexpected shape, so Production divergence is caught.
-- LOCAL/SANDBOX ONLY: NOT applied to Production (refuses the Production project without printingbg.allow_production='yes'). Requires 005j-01.
begin;
do $$
begin
  if current_setting('printingbg.supabase_project_ref', true) = 'gyzjiwuaczfjrkztwjzm'
     and coalesce(current_setting('printingbg.allow_production', true), '') <> 'yes' then
    raise exception 'owner_id protection is not approved for Production';
  end if;
  if to_regprocedure('public.is_shop_owner(uuid)') is null then raise exception 'Missing prerequisite 005j-01'; end if;
end $$;

do $$
declare
  p record; nq text; nw text; n integer := 0;
  pat text := 'EXISTS\s*\(\s*SELECT\s+1\s+FROM\s+(?:public\.)?shops(?:\s+(\w+))?\s+WHERE\s*\(\(\s*(\w+)\.id\s*=\s*([\w.]+)\s*\)\s+AND\s+\(\s*\2\.owner_id\s*=\s*auth\.uid\(\)\s*\)\s*\)\s*\)';
  pat_join text := 'EXISTS\s*\(\s*SELECT\s+1\s+FROM\s+\((\w+)\s+(\w+)\s+JOIN\s+shops\s+(\w+)\s+ON\s*\(\(\3\.id\s*=\s*\2\.shop_id\)\)\)\s+WHERE\s*\(\(\2\.id\s*=\s*([\w.]+)\)\s+AND\s+\(\3\.owner_id\s*=\s*auth\.uid\(\)\)\)\)';
begin
  for p in select * from pg_policies where schemaname = 'public' and (qual ~ 'owner_id' or with_check ~ 'owner_id') loop
    nq := p.qual; nw := p.with_check;
    if p.tablename = 'shops' then
      -- own table: owner check on the existing row (the billing_guard trigger already forbids changing owner_id from a browser role)
      if p.cmd = 'INSERT' then continue; end if; -- WITH CHECK (auth.uid() = owner_id) reads the NEW row, needs no SELECT privilege
      nq := regexp_replace(nq, '^\(auth\.uid\(\)\s*=\s*owner_id\)$', 'public.is_shop_owner(id)');
    else
      nq := regexp_replace(nq, pat, 'public.is_shop_owner(\3)', 'gi');
      nw := regexp_replace(nw, pat, 'public.is_shop_owner(\3)', 'gi');
      nq := regexp_replace(nq, pat_join, 'EXISTS (SELECT 1 FROM public.\1 \2 WHERE \2.id = \4 AND public.is_shop_owner(\2.shop_id))', 'gi');
      nw := regexp_replace(nw, pat_join, 'EXISTS (SELECT 1 FROM public.\1 \2 WHERE \2.id = \4 AND public.is_shop_owner(\2.shop_id))', 'gi');
    end if;
    if nq ~ 'owner_id' or nw ~ 'owner_id' then
      raise exception 'Unexpected policy shape: %.% (%)', p.tablename, p.policyname, left(coalesce(nq, nw), 200);
    end if;
    if nq is distinct from p.qual or nw is distinct from p.with_check then
      execute format('alter policy %I on public.%I %s %s', p.policyname, p.tablename,
        case when nq is not null then format('using (%s)', nq) else '' end,
        case when nw is not null then format('with check (%s)', nw) else '' end);
      n := n + 1;
    end if;
  end loop;
  raise notice 'rewrote % policies', n;
end $$;

-- invoker functions that read shops.owner_id as the caller
do $$
declare d text; nd text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'protect_conversation_counters';
  if d is not null and d ~ 's\.owner_id\s*=\s*auth\.uid\(\)' then
    nd := regexp_replace(d, 'exists\s*\(\s*select\s+1\s+from\s+public\.shops\s+s\s+where\s+s\.id\s*=\s*old\.shop_id\s+and\s+s\.owner_id\s*=\s*auth\.uid\(\)\s*\)', 'public.is_shop_owner(old.shop_id)', 'i');
    if nd = d then
      -- some definitions use "select 1 from ... into/if" forms; fall back to the generic inner expression
      nd := regexp_replace(d, 'select\s+1\s+from\s+public\.shops\s+s\s+where\s+s\.id\s*=\s*old\.shop_id\s+and\s+s\.owner_id\s*=\s*auth\.uid\(\)', 'select 1 where public.is_shop_owner(old.shop_id)', 'i');
    end if;
    if nd = d or nd ~ 's\.owner_id' then raise exception 'Unexpected protect_conversation_counters shape'; end if;
    execute nd;
  end if;
end $$;
-- pure function of auth.uid() and the object path: safe to run as its owner
do $$ begin
  if to_regprocedure('public.owns_marketplace_image_path(text)') is not null then
    alter function public.owns_marketplace_image_path(text) security definer set search_path = public, storage;
  end if;
end $$;

-- the actual withdrawal (column privilege granted in 005j-01 for `authenticated` only)
revoke select (owner_id) on public.shops from authenticated;
revoke select (owner_id) on public.shops from anon;

do $$
declare left_over integer;
begin
  select count(*) into left_over from pg_policies where schemaname = 'public' and tablename <> 'shops' and (qual ~ 'owner_id' or with_check ~ 'owner_id');
  if left_over > 0 then raise exception '% policies still read owner_id', left_over; end if;
end $$;
commit;
