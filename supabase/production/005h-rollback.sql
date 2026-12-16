-- Mission 005H: NON-DESTRUCTIVE rollback of 005h-01. NOT APPLIED. Use only on the owner's explicit decision.
-- Removes the new functions only. The 005H code calls them, so roll the code back first (`vercel promote <previous deployment>`).
-- Hard rules (after release these tables may hold real financial history):
--   * NO DROP TABLE, NO DELETE, NO TRUNCATE: billing_subscriptions and billing_plan_changes stay with their data (audit trail);
--   * the column shops.stripe_live_customer_id stays (it existed in Production before 005H);
--   * the widened notification kinds stay (rows may already use them);
--   * rights already written to shops (billing_live_plan_id / billing_live_plan_until / stripe_live_subscription_id) are NOT touched.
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
drop function if exists public.billing_lifecycle_cycle(timestamptz);
drop function if exists public.apply_subscription_state(text,text,text,bigint,uuid,jsonb);
drop function if exists public.billing_downgrade_canceled(uuid,text);
drop function if exists public.billing_change_result(uuid,text,text,text,text);
drop function if exists public.billing_change_claim(uuid,uuid);
drop function if exists public.billing_change_quote(uuid,text,text,text,uuid,bigint,integer,integer,timestamptz);
drop function if exists public.billing_keep_choose(uuid,uuid[]);
drop function if exists public.billing_enforce_shop_limit(uuid);
drop function if exists public.shop_cap_with_offer(uuid,text);
drop function if exists public.billing_plan_rank(text);
drop function if exists public.billing_platform();
notify pgrst,'reload schema';
commit;
