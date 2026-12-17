-- ROLLBACK of 005j-00 … 005j-07 (and the 005j-08 contract). NO DATA IS DELETED: every table created by 005j is MOVED to schema `rollback_archive` with all its
-- rows (invoices, ledger, consents, requests, audit, incidents, …); only functions, views, policies and one trigger are dropped. Browser roles cannot reach the
-- archive schema. Original tables (shops, listings, orders, profiles, …) are not modified (values), except that table-level SELECT on `shops` is restored.
-- Order of use: 1) put the PREVIOUS site version live again (it works at every schema stage), 2) run this file, 3) verify, 4) keep the archive for the legal/financial retention period.
-- Policies on existing tables that 005j-02 rewrote to is_shop_owner() keep the same meaning and are left in place (so is_shop_owner() is kept).
-- Immutability trigger functions (append_only, billing_*_guard, commission_entries_guard, legal_declarations_immutable) are KEPT so archived financial rows stay protected.
-- 005i-02 (listing is_featured guard) is separate: 005i-02-rollback.sql. To restore archived data later: drop the re-created empty table and
--   alter table rollback_archive_<timestamp>.<t> set schema public;  (done by hand, per table, after review).
begin;
do $$
begin
  if current_setting('printingbg.supabase_project_ref', true) = 'gyzjiwuaczfjrkztwjzm'
     and coalesce(current_setting('printingbg.allow_production', true), '') <> 'yes' then
    raise exception 'Rollback is not approved for Production';
  end if;
end $$;
set local lock_timeout = '10s';

-- 1) previous site version: browser roles can read `shops` as before
grant select on public.shops to anon, authenticated;

-- 2) views and the new-shop trigger (they only serve the new site version)
drop view if exists public.my_shop;
drop view if exists public.shops_public;
drop trigger if exists seller_profile_for_new_shop on public.shops;
drop function if exists public.seller_profile_for_new_shop();

-- 3) archive every table 005j created (policies dropped first: RLS stays enabled = deny by default)
-- one archive schema PER RUN (name printed in the notices and stored in the comment of each table): re-running never collides with an earlier archive
do $$
declare
  t text; p record; n bigint; moved integer := 0; arch text := 'rollback_archive_' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISS');
  tables text[] := array['audit_log','consent_records','legal_declarations','legal_rules','seller_declarations','seller_profiles','shop_private',
    'listing_gpsr','legal_documents',
    'commission_charges','commission_events','commission_entries','billing_document_lines','billing_documents','billing_number_sequences','billing_settings','tax_regimes',
    'billing_document_emails','billing_document_files',
    'legal_mail_outbox','listing_legal_flags','order_withdrawals','safety_reports','seller_complaints','seller_restrictions','terms_notices',
    'privacy_requests','retention_policies','security_incident_events','security_incidents',
    'connect_link_archive'];
begin
  execute format('create schema %I', arch);
  execute format('revoke all on schema %I from public, anon, authenticated', arch);
  foreach t in array tables loop
    if to_regclass('public.' || t) is null then continue; end if;
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format('select count(*) from public.%I', t) into n;
    execute format('alter table public.%I set schema %I', t, arch);
    execute format('revoke all on %I.%I from anon, authenticated', arch, t);
    execute format('comment on table %I.%I is %L', arch, t, 'archived by 005j-rollback; rows at archive time: ' || n);
    raise notice 'archived % (% rows) into %', t, n, arch; moved := moved + 1;
  end loop;
  raise notice 'archived % tables into %', moved, arch;
end $$;

-- 4) functions (no data). Dropped WITHOUT cascade: a leftover dependency aborts the whole rollback.
do $$
declare f record;
  names text[] := array['audit_record','consent_record','seller_declare','seller_set_verification','staff_role_at_least',
    'billing_commission_draft','billing_issue_document','commission_accrue','commission_apply','commission_round_share','billing_subscription_draft',
    'legal_mail_enqueue','legal_min_days','order_withdrawal_ack','order_withdrawal_request','restriction_create','safety_report_decide','safety_report_submit',
    'seller_complaint_respond','seller_complaint_submit','terms_notice_create',
    'incident_open','incident_update','marketing_opted_in','privacy_erase','privacy_erasure_check','privacy_export','privacy_request_submit','privacy_request_update','retention_run',
    'connect_unlink','connect_unlink_check','marketing_recipients','seller_stripe_sync'];
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any(names) loop
    execute 'drop function ' || f.sig;
  end loop;
end $$;
notify pgrst, 'reload schema';
commit;
