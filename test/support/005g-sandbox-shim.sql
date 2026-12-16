-- Sandbox only: gives the Sandbox database the Production billing objects that 005g relies on (billing_live_offers and the live shop columns),
-- with the Production values (004c-01). Idempotent. Never run against Production.
create table if not exists public.billing_live_offers (
  id text primary key references public.plans(id), amount integer not null check(amount>=0),
  max_listings integer check(max_listings>0), approved boolean not null default false);
insert into public.billing_live_offers(id,amount,max_listings) values('free',0,3),('pro',990,25),('business',2490,null) on conflict do nothing;
alter table public.shops add column if not exists billing_live_plan_id text references public.billing_live_offers(id);
alter table public.shops add column if not exists billing_live_plan_until timestamptz;
alter table public.shops add column if not exists stripe_live_subscription_id text;
