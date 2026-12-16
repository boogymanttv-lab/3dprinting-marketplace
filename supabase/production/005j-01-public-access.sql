-- Mission 005J Phase 1: G6 completion (restrict direct API access to private shop columns), GPSR fields, unpublished legal documents,
-- extra DISABLED rules. LOCAL/SANDBOX ONLY: NOT applied to Production (refuses the Production project without printingbg.allow_production='yes').
-- No column is dropped or rewritten, no row is changed, nothing is hidden. Requires 005j-00-foundation.sql.
begin;
do $$
begin
  if current_setting('printingbg.supabase_project_ref', true) = 'gyzjiwuaczfjrkztwjzm'
     and coalesce(current_setting('printingbg.allow_production', true), '') <> 'yes' then
    raise exception 'Phase 1 is not approved for Production';
  end if;
  if to_regclass('public.seller_profiles') is null or to_regclass('public.legal_rules') is null then
    raise exception 'Missing prerequisite 005j-00-foundation';
  end if;
end $$;

-- ===== the one policy that anonymous catalog reads evaluate (listings is public) must not need shops.owner_id as the caller.
-- Same meaning, evaluated by a SECURITY DEFINER helper. Fails loudly if the live policy is not the known shape.
create or replace function public.is_shop_owner(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.shops s where s.id = p_shop and s.owner_id = auth.uid())
$$;
revoke all on function public.is_shop_owner(uuid) from public;
grant execute on function public.is_shop_owner(uuid) to anon, authenticated, service_role;
do $$
declare q text;
begin
  select qual into q from pg_policies where schemaname = 'public' and tablename = 'listings' and policyname = 'Shop owners can manage their listings';
  if q is null then raise exception 'Unexpected listings policies (owner policy missing)'; end if;
  if q !~ 'owner_id' then
    -- already rewritten (re-run): nothing to do
    return;
  end if;
  drop policy "Shop owners can manage their listings" on public.listings;
  create policy "Shop owners can manage their listings" on public.listings for all using (public.is_shop_owner(shop_id));
end $$;

-- ===== G6: column-level SELECT on shops for browser roles. service_role and the table owner keep everything.
-- Private = plan/billing state, VAT/company address and every Stripe identifier except the public "card payments enabled" flags.
-- owner_id stays readable by `authenticated` ONLY: 18 existing RLS policies (listings, orders, conversations, ...) evaluate shops.owner_id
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

-- the owner's own row, every column (the view runs with the owner's rights and filters on the caller)
create or replace view public.my_shop as select s.* from public.shops s where s.owner_id = auth.uid();
revoke all on public.my_shop from anon;
grant select on public.my_shop to authenticated;

-- public shop profile (no private columns); the seller badge stays NULL while its rule is off
drop view if exists public.shops_public;
create view public.shops_public as
select s.id, s.slug, s.name, s.description, s.logo_url, s.banner_url, s.city, s.phone, s.website, s.company_name, s.eik, s.rating,
  s.review_count, s.total_sales, s.is_active, s.created_at, s.verified_at, s.top_at, s.stripe_connect_charges_enabled,
  case when (select enabled from public.legal_rules where key = 'show_seller_badge') then sp.seller_type end as seller_type,
  case when (select enabled from public.legal_rules where key = 'show_seller_badge') then sp.declared_trader end as declared_trader
from public.shops s left join public.seller_profiles sp on sp.shop_id = s.id;
grant select on public.shops_public to anon, authenticated;

-- ===== extra disabled rules
insert into public.legal_rules(key, description) values
  ('seller_type_form', 'Show the seller type/declaration form to shop owners (needs an active declaration; DISABLED)'),
  ('seller_status_before_order', 'Show seller status (trader / consumer rights) before ordering (unconfirmed, DISABLED)'),
  ('ranking_transparency', 'Publish the page explaining how listings are ranked (DISABLED)')
on conflict (key) do nothing;

-- ===== R5 GPSR: per-listing safety fields, written by the shop owner, shown publicly when the rule is on
create table if not exists public.listing_gpsr (
  listing_id uuid primary key references public.listings(id) on delete cascade,
  manufacturer_name text check (length(manufacturer_name) <= 200),
  manufacturer_address text check (length(manufacturer_address) <= 400),
  manufacturer_email text check (length(manufacturer_email) <= 200),
  responsible_person text check (length(responsible_person) <= 400),
  product_identifier text check (length(product_identifier) <= 120),
  safety_warnings text check (length(safety_warnings) <= 2000),
  updated_at timestamptz not null default now()
);
alter table public.listing_gpsr enable row level security;
drop policy if exists "listing_gpsr public read" on public.listing_gpsr;
drop policy if exists "listing_gpsr owner write" on public.listing_gpsr;
create policy "listing_gpsr public read" on public.listing_gpsr for select to anon, authenticated using (true);
create policy "listing_gpsr owner write" on public.listing_gpsr for all to authenticated
  using (exists (select 1 from public.listings l join public.shops s on s.id = l.shop_id where l.id = listing_id and s.owner_id = auth.uid()))
  with check (exists (select 1 from public.listings l join public.shops s on s.id = l.shop_id where l.id = listing_id and s.owner_id = auth.uid()));

revoke insert, update, delete, truncate on public.listing_gpsr from anon;
grant select on public.listing_gpsr to anon, authenticated;
grant select, insert, update, delete on public.listing_gpsr to authenticated;

-- ===== U9/R11/G11: legal documents. Drafts are staff-only; the public sees only rows with status 'published' (none exist).
create table if not exists public.legal_documents (
  id uuid primary key default gen_random_uuid(),
  slug text not null check (slug ~ '^[a-z0-9-]{3,60}$'),
  version integer not null check (version > 0),
  title text not null check (length(title) between 1 and 200),
  body text not null check (length(body) between 1 and 100000),
  status text not null default 'draft' check (status in ('draft', 'published', 'retired')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (slug, version),
  check ((status = 'published') = (published_at is not null) or status = 'retired')
);
alter table public.legal_documents enable row level security;
drop policy if exists "legal_documents public published" on public.legal_documents;
drop policy if exists "legal_documents staff read" on public.legal_documents;
create policy "legal_documents public published" on public.legal_documents for select to anon, authenticated using (status = 'published');
create policy "legal_documents staff read" on public.legal_documents for select to authenticated using (public.staff_role_at_least('operator'));
revoke insert, update, delete on public.legal_documents from anon, authenticated;
grant select on public.legal_documents to anon, authenticated;

grant all on public.listing_gpsr, public.legal_documents to service_role;

commit;
