-- Mission 005I-C: NON-DESTRUCTIVE rollback of 005i-01. NOT APPLIED. Use only on the owner's explicit decision.
-- Removes the new functions only. The 005I-C code calls them, so roll the code back first (`vercel promote <previous deployment>`).
-- Hard rules: NO DROP TABLE, NO DROP COLUMN, NO DELETE: billing_cron_runs and the added columns stay (they are bookkeeping, hold no rights,
-- and the previous code ignores them). Nothing in billing_subscriptions / billing_checkouts / shops is changed.
begin;
set local lock_timeout='5s';
set local statement_timeout='1min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    or to_regclass('public.billing_sandbox') is not null then
    raise exception 'Expected the verified Production project';
  end if;
end $$;
drop function if exists public.billing_health_summary(timestamptz);
drop function if exists public.billing_email_sweep(timestamptz);
drop function if exists public.order_email_defer(uuid,text,uuid,timestamptz);
drop function if exists public.plan_notification_defer(uuid,uuid,timestamptz,text);
drop function if exists public.billing_cron_record(text,text,jsonb,text,timestamptz);
drop function if exists public.billing_recovery_finish(uuid,boolean,integer,timestamptz);
drop function if exists public.billing_recovery_claim(integer,timestamptz);
drop function if exists public.billing_reconcile_release(uuid,uuid,timestamptz);
drop function if exists public.billing_reconcile_finish(uuid,uuid,boolean,text,integer,timestamptz);
drop function if exists public.billing_reconcile_claim(integer,timestamptz);
drop function if exists public.billing_reconcile_interval(public.billing_subscriptions,timestamptz);
notify pgrst,'reload schema';
commit;
