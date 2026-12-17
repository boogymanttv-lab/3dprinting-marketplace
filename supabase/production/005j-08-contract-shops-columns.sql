-- Mission 005J D37: CONTRACT step of the shops privacy change (expand/contract). LOCAL/SANDBOX ONLY: NOT applied to Production (needs the owner's approval).
-- Apply ONLY after (1) 005j-01 and 005j-02 are applied, (2) the NEW site version is live and the previous version is no longer served
-- (it reads `shops` columns/owner_id directly from the browser roles and would get permission errors). Rollback: 005j-08-rollback.sql (restores table-level SELECT).
-- No row is changed; service_role and the table owner keep everything.
begin;
do $$
begin
  if current_setting('printingbg.supabase_project_ref', true) = 'gyzjiwuaczfjrkztwjzm'
     and coalesce(current_setting('printingbg.allow_production', true), '') <> 'yes' then
    raise exception 'Contract step is not approved for Production';
  end if;
  if to_regprocedure('public.is_shop_owner(uuid)') is null or to_regclass('public.shops_public') is null or to_regclass('public.my_shop') is null then
    raise exception 'Missing expand steps 005j-01 / 005j-02';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename <> 'shops' and (qual ~ 'owner_id' or with_check ~ 'owner_id')) then
    raise exception 'A policy still reads shops.owner_id as the caller (005j-02 not applied)';
  end if;
end $$;

-- ===== G6: column-level SELECT on shops for browser roles. service_role and the table owner keep everything.
-- Private = plan/billing state, VAT/company address and every Stripe identifier except the public "card payments enabled" flags.
-- owner_id stays readable by `authenticated` until the final revoke below: 18 existing RLS policies (listings, orders, conversations, ...) evaluate shops.owner_id
-- as the calling user, so withdrawing it needs those policies rewritten first (follow-up, needs a Production policy audit). It is hidden from anon.
do $$
declare base text; cols_anon text; cols_auth text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into base
  from information_schema.columns
  where table_schema = 'public' and table_name = 'shops'
    and column_name not in ('owner_id', 'vat_number', 'company_address', 'plan_id', 'plan_expires_at', 'plan_starts_at', 'billing_interval')
    and column_name not like 'billing\_%' and (column_name not like 'stripe\_%' or column_name in ('stripe_connect_charges_enabled', 'stripe_live_connect_charges_enabled'));
  revoke select on public.shops from anon, authenticated;
  execute format('grant select (%s) on public.shops to anon', base);
  execute format('grant select (%s, owner_id) on public.shops to authenticated', base);
end $$;

-- the actual withdrawal of owner_id (previously the last lines of 005j-02)
revoke select (owner_id) on public.shops from authenticated;
revoke select (owner_id) on public.shops from anon;
notify pgrst, 'reload schema';
commit;
