-- Mission 005G: Production SQL 01 of 03 (plan catalog for the final business model). NOT APPLIED. Run only after the owner's approval.
-- Final plans: Free 0 EUR / 3 active listings, Build 4.99 EUR / 10, Build Pro 9.90 EUR / 25 (internal id 'pro', Stripe ids unchanged),
-- Business 24.90 EUR / unlimited. Additive: the legacy plans (starter, unlimited, the old pro/business limits) and every historical
-- row stay untouched; nobody's current rights change. Approval flags (billing_live_offers.approved) stay as they are: this file sells nothing.
begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    or to_regclass('public.billing_sandbox') is not null then
    raise exception 'Expected the verified Production project';
  end if;
  if to_regclass('public.plans') is null or to_regclass('public.billing_live_offers') is null or to_regclass('public.billing_checkouts') is null then
    raise exception 'Missing prerequisite billing tables';
  end if;
end $$;

-- 'build' must exist in plans (billing_checkouts.plan_id and billing_live_offers.id reference it). Its legacy-plan row records the same limit.
insert into public.plans (id, name, price_monthly, max_listings, description, features, sort_order, price_yearly)
values ('build', 'Build', 4.99, 10, 'До 10 активни обяви', '[]'::jsonb, 6, null)
on conflict (id) do nothing;

insert into public.billing_live_offers (id, amount, max_listings, approved)
values ('build', 499, 10, false)
on conflict (id) do nothing;

-- Allow a subscription checkout for 'build' (widening only; every existing row already satisfies the new check).
do $$
declare c text;
begin
  select conname into c from pg_constraint
   where conrelid = 'public.billing_checkouts'::regclass and contype = 'c'
     and pg_get_constraintdef(oid) like '%plan_id = ANY%' and pg_get_constraintdef(oid) like '%''pro''%';
  if c is not null then execute format('alter table public.billing_checkouts drop constraint %I', c); end if;
  alter table public.billing_checkouts add constraint billing_checkouts_subscription_plan_check
    check (kind <> 'subscription' or (customer is not null and price_id is not null and plan_id is not null
      and plan_id = any (array['build','pro','business']::text[])));
end $$;

do $$
begin
  if not exists(select 1 from public.billing_live_offers where id='build' and amount=499 and max_listings=10)
    or not exists(select 1 from public.billing_live_offers where id='pro' and amount=990 and max_listings=25)
    or not exists(select 1 from public.billing_live_offers where id='business' and amount=2490 and max_listings is null)
    or not exists(select 1 from public.billing_live_offers where id='free' and amount=0 and max_listings=3) then
    raise exception 'Post-check failed: final plan offers';
  end if;
end $$;
notify pgrst,'reload schema';
commit;
-- Rollback (nothing existing is changed): delete from billing_live_offers where id='build' (only while unused);
-- the widened check and the extra plans row are harmless to leave.
