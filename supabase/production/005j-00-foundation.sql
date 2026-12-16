-- Mission 005J Phase 0 (Foundation): U1 seller types/statuses/versioned declarations, G6 public/private split, R10/G9 audit log,
-- G1 consent register, U6 additive backfill. LOCAL/SANDBOX ONLY: NOT applied to Production (it refuses the Production project unless
-- printingbg.allow_production='yes', which only an approved Production run sets).
-- Additive only: no column is dropped or rewritten, no existing policy or function changes, nothing is hidden, no right changes.
-- Unconfirmed legal rules exist only as DISABLED rows in legal_rules; declarations are inactive until published.
begin;
do $$
begin
  if current_setting('printingbg.supabase_project_ref', true) = 'gyzjiwuaczfjrkztwjzm'
     and coalesce(current_setting('printingbg.allow_production', true), '') <> 'yes' then
    raise exception 'Phase 0 foundation is not approved for Production';
  end if;
  if to_regclass('public.shops') is null or to_regclass('public.profiles') is null then
    raise exception 'Missing prerequisites (shops, profiles)';
  end if;
end $$;

-- ===== role helper (staff = operator or super_admin); SECURITY DEFINER so RLS on profiles is not re-entered
create or replace function public.staff_role_at_least(min_role text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and coalesce(p.is_deactivated, false) = false
    and case min_role when 'super_admin' then p.role = 'super_admin' else p.role in ('operator', 'super_admin') end)
$$;
revoke all on function public.staff_role_at_least(text) from public;
grant execute on function public.staff_role_at_least(text) to anon, authenticated, service_role;

-- ===== U1: configurable legal rules (all disabled; nothing reads them to restrict a shop in this phase)
create table if not exists public.legal_rules (
  key text primary key check (key ~ '^[a-z0-9_]+$'),
  enabled boolean not null default false,
  config jsonb not null default '{}',
  description text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.legal_rules enable row level security;
drop policy if exists "legal_rules readable" on public.legal_rules;
create policy "legal_rules readable" on public.legal_rules for select to authenticated using (true);
revoke insert, update, delete on public.legal_rules from anon, authenticated;
insert into public.legal_rules(key, description) values
  ('require_seller_declaration', 'Require a seller type/trader declaration before publishing (unconfirmed, DISABLED)'),
  ('card_requires_confirmed_seller', 'Card payments only for confirmed sellers (unconfirmed, DISABLED)'),
  ('show_seller_badge', 'Show the seller type badge publicly (unconfirmed, DISABLED)'),
  ('withdrawal_button', 'Online withdrawal function for trader orders (unconfirmed, DISABLED)'),
  ('gpsr_listing_fields', 'GPSR fields required on listings (unconfirmed, DISABLED)'),
  ('dac7_reporting', 'DAC7 seller data and register (unconfirmed, DISABLED)')
on conflict (key) do nothing;

-- ===== U1: versioned declaration texts (immutable body; INACTIVE until published)
create table if not exists public.legal_declarations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('seller_type', 'trader_status', 'seller_terms')),
  version integer not null check (version > 0),
  locale text not null default 'bg',
  body text not null check (length(body) between 1 and 20000),
  active boolean not null default false,
  effective_from timestamptz,
  created_at timestamptz not null default now(),
  unique (kind, version, locale)
);
create or replace function public.legal_declarations_immutable() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'legal_declarations rows are never deleted'; end if;
  if new.kind is distinct from old.kind or new.version is distinct from old.version
     or new.locale is distinct from old.locale or new.body is distinct from old.body then
    raise exception 'legal_declarations text is immutable; publish a new version';
  end if;
  return new;
end $$;
drop trigger if exists legal_declarations_immutable on public.legal_declarations;
create trigger legal_declarations_immutable before update or delete on public.legal_declarations
  for each row execute function public.legal_declarations_immutable();
alter table public.legal_declarations enable row level security;
drop policy if exists "active declarations readable" on public.legal_declarations;
create policy "active declarations readable" on public.legal_declarations for select to anon, authenticated
  using (active or public.staff_role_at_least('operator'));
revoke insert, update, delete on public.legal_declarations from anon, authenticated;

-- ===== U1/U6: one row per shop; existing shops stay UNSET/UNCONFIRMED (no automatic classification)
create table if not exists public.seller_profiles (
  shop_id uuid primary key references public.shops(id) on delete cascade,
  seller_type text not null default 'unset' check (seller_type in ('unset', 'hobbyist', 'trader_individual', 'trader_company')),
  verification_status text not null default 'unconfirmed' check (verification_status in ('unconfirmed', 'pending', 'confirmed', 'restricted')),
  declared_trader boolean,
  declaration_id uuid references public.legal_declarations(id),
  declared_at timestamptz,
  verification_reason text,
  verification_changed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((declared_at is null) = (declaration_id is null))
);
alter table public.seller_profiles enable row level security;
drop policy if exists "seller_profiles owner or staff read" on public.seller_profiles;
create policy "seller_profiles owner or staff read" on public.seller_profiles for select to authenticated
  using (exists (select 1 from public.shops s where s.id = shop_id and s.owner_id = auth.uid()) or public.staff_role_at_least('operator'));
revoke insert, update, delete on public.seller_profiles from anon, authenticated;

insert into public.seller_profiles(shop_id) select id from public.shops on conflict (shop_id) do nothing;
create or replace function public.seller_profile_for_new_shop() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.seller_profiles(shop_id) values (new.id) on conflict do nothing;
  return new;
end $$;
revoke all on function public.seller_profile_for_new_shop() from public;
drop trigger if exists seller_profile_for_new_shop on public.shops;
create trigger seller_profile_for_new_shop after insert on public.shops for each row execute function public.seller_profile_for_new_shop();

-- append-only history of declarations
create table if not exists public.seller_declarations (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  user_id uuid not null,
  declaration_id uuid not null references public.legal_declarations(id),
  seller_type text not null check (seller_type in ('hobbyist', 'trader_individual', 'trader_company')),
  declared_trader boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists seller_declarations_shop_idx on public.seller_declarations(shop_id, created_at desc);
alter table public.seller_declarations enable row level security;
drop policy if exists "seller_declarations owner or staff read" on public.seller_declarations;
create policy "seller_declarations owner or staff read" on public.seller_declarations for select to authenticated
  using (user_id = auth.uid() or public.staff_role_at_least('operator'));
revoke insert, update, delete on public.seller_declarations from anon, authenticated;

create or replace function public.append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'TRUNCATE' then raise exception '% is append-only', tg_table_name; end if;
  raise exception '% is append-only', tg_table_name;
end $$;
drop trigger if exists seller_declarations_append_only on public.seller_declarations;
create trigger seller_declarations_append_only before update or delete on public.seller_declarations
  for each row execute function public.append_only();

-- the owner declares; it never confirms anything
create or replace function public.seller_declare(p_shop uuid, p_type text, p_trader boolean, p_declaration uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); decl record; hid uuid;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if p_type not in ('hobbyist', 'trader_individual', 'trader_company') then raise exception 'invalid_seller_type'; end if;
  if p_trader is null then raise exception 'trader_flag_required'; end if;
  if not exists (select 1 from public.shops where id = p_shop and owner_id = uid) then raise exception 'not_shop_owner'; end if;
  select * into decl from public.legal_declarations where id = p_declaration and active;
  if not found then raise exception 'no_active_declaration'; end if;
  insert into public.seller_declarations(shop_id, user_id, declaration_id, seller_type, declared_trader)
    values (p_shop, uid, decl.id, p_type, p_trader) returning id into hid;
  update public.seller_profiles set seller_type = p_type, declared_trader = p_trader, declaration_id = decl.id,
    declared_at = now(), updated_at = now() where shop_id = p_shop;
  return hid;
end $$;
revoke all on function public.seller_declare(uuid, text, boolean, uuid) from public;
grant execute on function public.seller_declare(uuid, text, boolean, uuid) to authenticated;

-- ===== R10/G9: general audit log (append-only; metadata is minimised and may not carry personal fields or secrets)
create table if not exists public.audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  actor_role text,
  action text not null check (action ~ '^[a-z0-9_.:-]{3,80}$'),
  entity_type text not null check (entity_type ~ '^[a-z0-9_]{2,40}$'),
  entity_id text,
  outcome text not null default 'ok' check (outcome in ('ok', 'denied', 'error')),
  metadata jsonb not null default '{}' check (pg_column_size(metadata) <= 4096)
);
create index if not exists audit_log_at_idx on public.audit_log(at desc);
create index if not exists audit_log_entity_idx on public.audit_log(entity_type, entity_id, at desc);
create index if not exists audit_log_actor_idx on public.audit_log(actor_id, at desc);
drop trigger if exists audit_log_append_only on public.audit_log;
create trigger audit_log_append_only before update or delete on public.audit_log for each row execute function public.append_only();
drop trigger if exists audit_log_no_truncate on public.audit_log;
create trigger audit_log_no_truncate before truncate on public.audit_log for each statement execute function public.append_only();
alter table public.audit_log enable row level security;
drop policy if exists "audit_log operator read" on public.audit_log;
create policy "audit_log operator read" on public.audit_log for select to authenticated using (public.staff_role_at_least('operator'));
revoke insert, update, delete, truncate on public.audit_log from anon, authenticated;

create or replace function public.audit_record(p_actor uuid, p_role text, p_action text, p_entity_type text, p_entity_id text,
  p_outcome text default 'ok', p_metadata jsonb default '{}') returns bigint
language plpgsql security definer set search_path = public as $$
declare k text; nid bigint;
begin
  if jsonb_typeof(coalesce(p_metadata, '{}'::jsonb)) <> 'object' then raise exception 'metadata_must_be_object'; end if;
  for k in select jsonb_object_keys(coalesce(p_metadata, '{}'::jsonb)) loop
    if lower(k) ~ '(^|_)(email|phone|password|passwd|token|secret|iban|address|card|tin|name)($|_)|api_?key' then
      raise exception 'metadata key % is not allowed (personal data or secret)', k;
    end if;
  end loop;
  insert into public.audit_log(actor_id, actor_role, action, entity_type, entity_id, outcome, metadata)
    values (p_actor, p_role, p_action, p_entity_type, p_entity_id, coalesce(p_outcome, 'ok'), coalesce(p_metadata, '{}'::jsonb))
    returning id into nid;
  return nid;
end $$;
revoke all on function public.audit_record(uuid, text, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.audit_record(uuid, text, text, text, text, text, jsonb) to service_role;

-- admin-only status change; the caller is audited in the same transaction
create or replace function public.seller_set_verification(p_shop uuid, p_status text, p_reason text, p_actor uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
declare prev text;
begin
  if p_status not in ('unconfirmed', 'pending', 'confirmed', 'restricted') then raise exception 'invalid_status'; end if;
  select verification_status into prev from public.seller_profiles where shop_id = p_shop for update;
  if not found then raise exception 'unknown_shop'; end if;
  update public.seller_profiles set verification_status = p_status, verification_reason = left(p_reason, 500),
    verification_changed_at = now(), updated_at = now() where shop_id = p_shop;
  perform public.audit_record(p_actor, p_role, 'seller.verification', 'shop', p_shop::text, 'ok',
    jsonb_build_object('from', prev, 'to', p_status));
end $$;
revoke all on function public.seller_set_verification(uuid, text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.seller_set_verification(uuid, text, text, uuid, text) to service_role;

-- ===== G1: consent register (grants, refusals and withdrawals; no IP, no user agent; independent of accepting analytics)
create table if not exists public.consent_records (
  id bigserial primary key,
  subject_id uuid references auth.users(id) on delete set null,
  visitor_id text check (visitor_id ~ '^[A-Za-z0-9_-]{16,64}$'),
  purpose text not null check (purpose in ('analytics', 'advertising', 'personalization', 'marketing_email')),
  decision text not null check (decision in ('granted', 'denied', 'withdrawn')),
  text_version text not null check (text_version ~ '^[A-Za-z0-9._-]{1,40}$'),
  source text not null check (source in ('banner', 'settings', 'account')),
  created_at timestamptz not null default now()
);
create index if not exists consent_records_subject_idx on public.consent_records(subject_id, purpose, id desc);
create index if not exists consent_records_visitor_idx on public.consent_records(visitor_id, purpose, id desc);
drop trigger if exists consent_records_append_only on public.consent_records;
create trigger consent_records_append_only before update or delete on public.consent_records for each row execute function public.append_only();
alter table public.consent_records enable row level security;
drop policy if exists "consent_records own read" on public.consent_records;
create policy "consent_records own read" on public.consent_records for select to authenticated
  using (subject_id = auth.uid() or public.staff_role_at_least('super_admin'));
revoke insert, update, delete on public.consent_records from anon, authenticated;

-- one row per purpose; an identical consecutive decision is not stored again (idempotent, minimal)
create or replace function public.consent_record(p_visitor text, p_subject uuid, p_purposes text[], p_decision text,
  p_version text, p_source text) returns integer
language plpgsql security definer set search_path = public as $$
declare pur text; last_decision text; n integer := 0;
begin
  if p_visitor is null and p_subject is null then raise exception 'subject_or_visitor_required'; end if;
  if p_purposes is null or cardinality(p_purposes) = 0 or cardinality(p_purposes) > 4 then raise exception 'purposes_required'; end if;
  if (select count(*) from public.consent_records where created_at > now() - interval '1 hour'
      and ((p_subject is not null and subject_id = p_subject) or (p_subject is null and visitor_id = p_visitor))) >= 20 then
    raise exception 'rate_limited';
  end if;
  foreach pur in array p_purposes loop
    select decision into last_decision from public.consent_records
      where purpose = pur and ((p_subject is not null and subject_id = p_subject) or (p_subject is null and visitor_id = p_visitor))
      order by id desc limit 1;
    if last_decision is distinct from p_decision then
      insert into public.consent_records(subject_id, visitor_id, purpose, decision, text_version, source)
        values (p_subject, p_visitor, pur, p_decision, p_version, p_source);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.consent_record(text, uuid, text[], text, text, text) from public, anon, authenticated;
grant execute on function public.consent_record(text, uuid, text[], text, text, text) to service_role;

-- ===== G6: private seller details (owner only; staff read goes through the audited service path) and a public view without private columns
create table if not exists public.shop_private (
  shop_id uuid primary key references public.shops(id) on delete cascade,
  legal_name text check (length(legal_name) <= 200),
  legal_address text check (length(legal_address) <= 400),
  tin text check (length(tin) <= 40),
  contact_email text check (length(contact_email) <= 200),
  updated_at timestamptz not null default now()
);
alter table public.shop_private enable row level security;
drop policy if exists "shop_private owner select" on public.shop_private;
drop policy if exists "shop_private owner insert" on public.shop_private;
drop policy if exists "shop_private owner update" on public.shop_private;
drop policy if exists "shop_private owner delete" on public.shop_private;
create policy "shop_private owner select" on public.shop_private for select to authenticated
  using (exists (select 1 from public.shops s where s.id = shop_id and s.owner_id = auth.uid()));
create policy "shop_private owner insert" on public.shop_private for insert to authenticated
  with check (exists (select 1 from public.shops s where s.id = shop_id and s.owner_id = auth.uid()));
create policy "shop_private owner update" on public.shop_private for update to authenticated
  using (exists (select 1 from public.shops s where s.id = shop_id and s.owner_id = auth.uid()))
  with check (exists (select 1 from public.shops s where s.id = shop_id and s.owner_id = auth.uid()));
create policy "shop_private owner delete" on public.shop_private for delete to authenticated
  using (exists (select 1 from public.shops s where s.id = shop_id and s.owner_id = auth.uid()));
revoke all on public.shop_private from anon;

-- explicit allow-list: no owner_id, phone, company/EIK/VAT, Stripe identifiers or billing state. The badge stays NULL while the rule is off.
drop view if exists public.shops_public;
create view public.shops_public as
select s.id, s.slug, s.name, s.description, s.logo_url, s.banner_url, s.city, s.website, s.rating, s.review_count, s.total_sales,
  s.is_active, s.created_at,
  case when (select enabled from public.legal_rules where key = 'show_seller_badge') then sp.seller_type end as seller_type,
  case when (select enabled from public.legal_rules where key = 'show_seller_badge') then sp.declared_trader end as declared_trader
from public.shops s left join public.seller_profiles sp on sp.shop_id = s.id;
grant select on public.shops_public to anon, authenticated;

-- anonymous visitors reach none of the private tables (RLS already filters; this removes the privilege too)
revoke all on public.consent_records, public.audit_log, public.seller_profiles, public.seller_declarations, public.legal_rules from anon;
revoke usage on sequence public.audit_log_id_seq, public.consent_records_id_seq from anon, authenticated;

-- explicit Data API grants (new tables are NOT exposed to the browser roles by default); RLS still decides the rows
grant select on public.legal_rules, public.seller_profiles, public.seller_declarations, public.audit_log, public.consent_records to authenticated;
grant select on public.legal_declarations to anon, authenticated;
grant select, insert, update, delete on public.shop_private to authenticated;
-- the server (service_role) needs explicit grants too on projects where new tables are not auto-granted
grant all on public.legal_rules, public.legal_declarations, public.seller_profiles, public.seller_declarations, public.audit_log, public.consent_records, public.shop_private to service_role;
grant usage, select on sequence public.audit_log_id_seq, public.consent_records_id_seq to service_role;

commit;
