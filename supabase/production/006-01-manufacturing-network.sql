-- Mission 006 (Manufacturing Network): production-request spec, private model files, shop capabilities, deterministic matches, structured offers with history,
-- offer clarifications, production stages with photos for custom orders. EXPAND ONLY; builds on the existing requests / request_offers / orders; NOT applied to Production.
-- No new payment path: acceptance still goes through accept_request_offer + the existing order flow. Rollback: 006-01-rollback.sql.
begin;
do $$
begin
  if current_setting('printingbg.supabase_project_ref', true) = 'gyzjiwuaczfjrkztwjzm'
     and coalesce(current_setting('printingbg.allow_production', true), '') <> 'yes' then
    raise exception 'Not approved for Production';
  end if;
  if to_regclass('public.requests') is null or to_regclass('public.request_offers') is null or to_regclass('public.orders') is null or to_regclass('public.shops') is null
     or to_regprocedure('public.accept_request_offer(uuid)') is null or to_regclass('storage.buckets') is null then
    raise exception 'Missing prerequisites (requests, offers, orders, shops, storage)';
  end if;
end $$;

-- ===== helper: is this shop the caller's (owner_id is not readable by browser roles)
create or replace function public.shop_is_mine(p_shop uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.shops s where s.id = p_shop and s.owner_id = auth.uid()) $$;
revoke all on function public.shop_is_mine(uuid) from public;
-- anon needs it too: the public capability policy evaluates it (it is false without a session)
grant execute on function public.shop_is_mine(uuid) to anon, authenticated;

-- ===== shop capabilities (public profile data; written only through the validated API)
create table if not exists public.shop_capabilities (
  shop_id uuid primary key references public.shops(id) on delete cascade,
  accepts_custom boolean not null default false,
  admin_disabled boolean not null default false,
  technologies text[] not null default '{}' check (technologies <@ array['fdm','sla','msla','sls','mjf','dlp','polyjet','other']::text[]),
  materials text[] not null default '{}' check (materials <@ array['pla','petg','abs','asa','tpu','nylon','resin','wood_fill','carbon_fiber','metal_powder','pc','other']::text[]),
  max_x_mm integer check (max_x_mm between 1 and 5000),
  max_y_mm integer check (max_y_mm between 1 and 5000),
  max_z_mm integer check (max_z_mm between 1 and 5000),
  capacity_per_week integer check (capacity_per_week between 0 and 100000),
  services text[] not null default '{}' check (services <@ array['modeling','sanding','painting','assembly','vapor_smoothing','dyeing','packaging']::text[]),
  availability text not null default 'unavailable' check (availability in ('available', 'limited', 'unavailable')),
  lead_days_min integer check (lead_days_min between 0 and 365),
  lead_days_max integer check (lead_days_max between 0 and 365),
  note text check (note is null or char_length(note) <= 500),
  updated_at timestamptz not null default now(),
  check (lead_days_max is null or lead_days_min is null or lead_days_max >= lead_days_min)
);

-- ===== request: production specification (buyer-owned, validated by CHECKs; the existing guard still protects status/buyer/accepted offer)
alter table public.requests add column if not exists kind text not null default 'general' check (kind in ('general', 'manufacturing'));
alter table public.requests add column if not exists technology text check (technology in ('fdm','sla','msla','sls','mjf','dlp','polyjet','other'));
alter table public.requests add column if not exists material text check (material in ('pla','petg','abs','asa','tpu','nylon','resin','wood_fill','carbon_fiber','metal_powder','pc','other'));
alter table public.requests add column if not exists color text check (color is null or char_length(color) <= 40);
alter table public.requests add column if not exists quality text check (quality in ('draft', 'standard', 'fine', 'ultra'));
alter table public.requests add column if not exists finishing text[] not null default '{}' check (finishing <@ array['sanding','painting','assembly','vapor_smoothing','dyeing']::text[]);
alter table public.requests add column if not exists size_x_mm numeric(8,2) check (size_x_mm > 0 and size_x_mm <= 5000);
alter table public.requests add column if not exists size_y_mm numeric(8,2) check (size_y_mm > 0 and size_y_mm <= 5000);
alter table public.requests add column if not exists size_z_mm numeric(8,2) check (size_z_mm > 0 and size_z_mm <= 5000);
alter table public.requests add column if not exists delivery text check (delivery in ('courier', 'pickup', 'either'));
alter table public.requests add column if not exists needs_modeling boolean not null default false;

-- server-controlled request state (buyers cannot write it): expiry, moderation, match bookkeeping
create table if not exists public.request_ops (
  request_id uuid primary key references public.requests(id) on delete cascade,
  expires_at timestamptz not null,
  moderation text not null default 'visible' check (moderation in ('visible', 'hidden')),
  moderation_note text check (moderation_note is null or char_length(moderation_note) <= 500),
  matched_at timestamptz,
  closed_reason text check (closed_reason in ('expired', 'cancelled', 'moderated')),
  updated_at timestamptz not null default now()
);
-- existing open requests get a 14-day grace period before the new 30-day expiry applies
insert into public.request_ops (request_id, expires_at)
  select id, case when status = 'open' then greatest(created_at + interval '30 days', now() + interval '14 days') else created_at + interval '30 days' end from public.requests
  on conflict do nothing;
create or replace function public.request_ops_init() returns trigger language plpgsql security definer set search_path = '' as $$
begin insert into public.request_ops (request_id, expires_at) values (new.id, now() + interval '30 days') on conflict do nothing; return new; end $$;
drop trigger if exists request_ops_init on public.requests;
create trigger request_ops_init after insert on public.requests for each row execute function public.request_ops_init();

-- hidden requests disappear from the public listing for everyone but their buyer (staff use the service role)
create or replace function public.request_is_visible(p_request uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select not exists (select 1 from public.request_ops o where o.request_id = p_request and o.moderation = 'hidden') $$;
revoke all on function public.request_is_visible(uuid) from public;
grant execute on function public.request_is_visible(uuid) to anon, authenticated;
drop policy if exists "Requests are viewable by everyone" on public.requests;
drop policy if exists requests_visible on public.requests;
create policy requests_visible on public.requests for select using (public.request_is_visible(id) or buyer_id = auth.uid());

-- ===== private files of a request (3D models and reference images)
create table if not exists public.request_files (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  owner_id uuid not null,
  kind text not null check (kind in ('model', 'image')),
  ext text not null check (ext in ('stl', 'obj', '3mf', 'step', 'stp', 'png', 'jpg', 'webp')),
  name text not null check (char_length(name) between 1 and 120),
  bytes integer not null check (bytes > 0 and bytes <= 26214400),
  path text not null unique,
  state text not null default 'pending' check (state in ('pending', 'ready')),
  created_at timestamptz not null default now()
);
create index if not exists request_files_request on public.request_files (request_id, created_at);
insert into storage.buckets (id, name, public, file_size_limit) values ('request-files', 'request-files', false, 26214400) on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('production-photos', 'production-photos', false, 4194304, array['image/png', 'image/jpeg', 'image/webp']) on conflict (id) do nothing;

create or replace function public.request_file_register(p_request uuid, p_owner uuid, p_kind text, p_ext text, p_name text, p_bytes integer, p_path text) returns uuid
language plpgsql security definer set search_path = public as $$
declare r public.requests; n integer; total bigint; v_id uuid;
begin
  select * into r from public.requests where id = p_request for update;
  if not found or r.buyer_id <> p_owner then raise exception 'not_owner'; end if;
  if r.status <> 'open' then raise exception 'request_closed'; end if;
  if p_kind not in ('model', 'image') or (p_kind = 'model' and p_ext not in ('stl', 'obj', '3mf', 'step', 'stp')) or (p_kind = 'image' and p_ext not in ('png', 'jpg', 'webp')) then raise exception 'invalid_kind'; end if;
  if p_bytes <= 0 or (p_kind = 'model' and p_bytes > 26214400) or (p_kind = 'image' and p_bytes > 5242880) then raise exception 'too_large'; end if;
  select count(*), coalesce(sum(bytes), 0) into n, total from public.request_files where request_id = p_request;
  if n >= 10 then raise exception 'too_many_files'; end if;
  if total + p_bytes > 104857600 then raise exception 'too_large'; end if;
  insert into public.request_files (request_id, owner_id, kind, ext, name, bytes, path) values (p_request, p_owner, p_kind, p_ext, left(p_name, 120), p_bytes, p_path) returning id into v_id;
  return v_id;
end $$;

-- ===== deterministic matches (computed server-side by the matching module; shops read their own through RLS)
create table if not exists public.request_matches (
  request_id uuid not null references public.requests(id) on delete cascade,
  shop_id uuid not null references public.shops(id) on delete cascade,
  score integer not null check (score between 0 and 100),
  reasons jsonb not null default '[]',
  warnings jsonb not null default '[]',
  created_at timestamptz not null default now(),
  primary key (request_id, shop_id)
);
create index if not exists request_matches_shop on public.request_matches (shop_id, created_at desc);

-- ===== offers: structured price, services, shipping, validity, revision history
alter table public.request_offers add column if not exists quantity integer check (quantity between 1 and 999999);
alter table public.request_offers add column if not exists unit_price numeric(10,2) check (unit_price > 0);
alter table public.request_offers add column if not exists services jsonb not null default '[]';
alter table public.request_offers add column if not exists services_total numeric(10,2) not null default 0 check (services_total >= 0);
alter table public.request_offers add column if not exists shipping_price numeric(10,2) not null default 0 check (shipping_price >= 0);
alter table public.request_offers add column if not exists valid_until timestamptz;
alter table public.request_offers add column if not exists revision integer not null default 1;
alter table public.request_offers add column if not exists closed_reason text check (closed_reason in ('expired', 'request_closed', 'withdrawn'));
alter table public.request_offers add column if not exists updated_at timestamptz not null default now();
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'request_offers_total_check') then
    alter table public.request_offers add constraint request_offers_total_check check (unit_price is null or abs(price - (unit_price * coalesce(quantity, 1) + services_total + shipping_price)) <= 0.005);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'request_offers_valid_check') then
    alter table public.request_offers add constraint request_offers_valid_check check (valid_until is null or valid_until <= created_at + interval '60 days');
  end if;
end $$;
create table if not exists public.request_offer_revisions (
  offer_id uuid not null references public.request_offers(id) on delete cascade,
  revision integer not null,
  snapshot jsonb not null,
  created_at timestamptz not null default now(),
  primary key (offer_id, revision)
);
create or replace function public.request_offer_revise() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (old.price, old.eta_days, old.message, old.unit_price, old.quantity, old.services, old.shipping_price, old.valid_until)
     is distinct from (new.price, new.eta_days, new.message, new.unit_price, new.quantity, new.services, new.shipping_price, new.valid_until) then
    insert into public.request_offer_revisions (offer_id, revision, snapshot) values (old.id, old.revision,
      jsonb_build_object('price', old.price, 'eta_days', old.eta_days, 'message', old.message, 'unit_price', old.unit_price, 'quantity', old.quantity, 'services', old.services,
        'shipping_price', old.shipping_price, 'valid_until', old.valid_until, 'at', coalesce(old.updated_at, old.created_at))) on conflict do nothing;
    new.revision := old.revision + 1;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists request_offer_revise on public.request_offers;
create trigger request_offer_revise before update on public.request_offers for each row execute function public.request_offer_revise();

-- one entry point for submit/edit: the total is computed HERE, never trusted from the client
create or replace function public.request_offer_submit(p_owner uuid, p_request uuid, p_unit numeric, p_qty integer, p_services jsonb, p_shipping numeric, p_eta integer, p_message text, p_valid_days integer)
returns table(offer_id uuid, revision integer, total numeric)
language plpgsql security definer set search_path = public as $$
declare r public.requests; o public.request_offers; s public.shops; svc numeric := 0; tot numeric; v_id uuid; v_rev integer; bad integer;
begin
  select * into s from public.shops where owner_id = p_owner and is_active;
  if not found then raise exception 'not_owner'; end if;
  select * into r from public.requests where id = p_request for share;
  if not found or r.status <> 'open' or r.buyer_id = p_owner or not public.request_is_visible(p_request) then raise exception 'request_closed'; end if;
  if p_unit is null or p_unit <= 0 or p_qty is null or p_qty < 1 or coalesce(p_shipping, 0) < 0 or p_valid_days is null or p_valid_days not between 1 and 30 or (p_eta is not null and p_eta not between 1 and 365) then raise exception 'invalid_offer'; end if;
  if jsonb_typeof(coalesce(p_services, '[]')) <> 'array' or jsonb_array_length(coalesce(p_services, '[]')) > 8 then raise exception 'invalid_offer'; end if;
  select count(*) into bad from jsonb_array_elements(coalesce(p_services, '[]')) x where not (char_length(coalesce(x->>'name', '')) between 1 and 60 and coalesce(x->>'price', '') ~ '^[0-9]{1,7}(\.[0-9]{1,2})?$');
  if bad > 0 then raise exception 'invalid_offer'; end if;
  select coalesce(sum((x->>'price')::numeric), 0) into svc from jsonb_array_elements(coalesce(p_services, '[]')) x;
  tot := round(p_unit * p_qty + svc + coalesce(p_shipping, 0), 2);
  if tot <= 0 or tot > 99999999.99 then raise exception 'invalid_offer'; end if;
  select * into o from public.request_offers where request_id = p_request and shop_id = s.id for update;
  if found then
    if o.status <> 'pending' then raise exception 'offer_closed'; end if;
    update public.request_offers set price = tot, unit_price = round(p_unit, 2), quantity = p_qty, services = coalesce(p_services, '[]'), services_total = svc, shipping_price = round(coalesce(p_shipping, 0), 2),
      eta_days = p_eta, message = nullif(left(trim(coalesce(p_message, '')), 1000), ''), valid_until = now() + make_interval(days => p_valid_days) where id = o.id returning id, request_offers.revision into v_id, v_rev;
  else
    insert into public.request_offers (request_id, shop_id, price, currency, unit_price, quantity, services, services_total, shipping_price, eta_days, message, valid_until)
      values (p_request, s.id, tot, 'EUR', round(p_unit, 2), p_qty, coalesce(p_services, '[]'), svc, round(coalesce(p_shipping, 0), 2), p_eta, nullif(left(trim(coalesce(p_message, '')), 1000), ''), now() + make_interval(days => p_valid_days))
      returning id, request_offers.revision into v_id, v_rev;
  end if;
  return query select v_id, v_rev, tot;
end $$;

-- ===== clarifications on an offer (buyer <-> offering shop)
create table if not exists public.request_offer_comments (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.request_offers(id) on delete cascade,
  author_id uuid not null,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  seen_at timestamptz
);
create index if not exists request_offer_comments_offer on public.request_offer_comments (offer_id, created_at);
create or replace function public.request_offer_comment_add(p_offer uuid, p_author uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare o public.request_offers; r public.requests; allowed boolean; v_id uuid;
begin
  select * into o from public.request_offers where id = p_offer;
  if not found then raise exception 'not_found'; end if;
  select * into r from public.requests where id = o.request_id;
  allowed := r.buyer_id = p_author or exists (select 1 from public.shops where id = o.shop_id and owner_id = p_author);
  if not allowed then raise exception 'not_owner'; end if;
  if o.status = 'declined' or r.status in ('expired', 'cancelled') then raise exception 'offer_closed'; end if;
  if (select count(*) from public.request_offer_comments where offer_id = p_offer) >= 60
     or (select count(*) from public.request_offer_comments where author_id = p_author and created_at > now() - interval '1 hour') >= 20 then raise exception 'rate_limited'; end if;
  insert into public.request_offer_comments (offer_id, author_id, body) values (p_offer, p_author, left(trim(p_body), 1000)) returning id into v_id;
  return v_id;
end $$;

-- ===== production stages of custom orders (order status stays the single source for accepted/processing/shipped/completed)
create table if not exists public.custom_orders (
  order_id uuid primary key references public.orders(id) on delete cascade,
  offer_id uuid not null unique references public.request_offers(id),
  request_id uuid not null references public.requests(id),
  shop_id uuid not null references public.shops(id),
  stage text not null default 'confirmed' check (stage in ('confirmed', 'preparation', 'in_production', 'finishing', 'quality_check', 'ready_to_ship', 'shipped', 'completed')),
  due_at date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists custom_orders_shop on public.custom_orders (shop_id, stage);
create table if not exists public.custom_order_events (
  id bigserial primary key,
  order_id uuid not null references public.custom_orders(order_id) on delete cascade,
  stage text not null,
  note text check (note is null or char_length(note) <= 500),
  actor uuid,
  at timestamptz not null default now()
);
create index if not exists custom_order_events_order on public.custom_order_events (order_id, at);
create table if not exists public.production_photos (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.custom_orders(order_id) on delete cascade,
  event_id bigint references public.custom_order_events(id) on delete set null,
  path text not null unique,
  mime text not null check (mime in ('image/png', 'image/jpeg', 'image/webp')),
  bytes integer not null check (bytes between 100 and 4194304),
  created_at timestamptz not null default now()
);

-- opens (idempotently) the production record of an order that came from an accepted offer; exactly one per order and one per offer
create or replace function public.custom_order_open(p_order uuid, p_owner uuid) returns text
language plpgsql security definer set search_path = public as $$
declare ord public.orders; off public.request_offers; c public.custom_orders;
begin
  select * into ord from public.orders where id = p_order for update;
  if not found or not exists (select 1 from public.shops where id = ord.shop_id and owner_id = p_owner) then raise exception 'not_owner'; end if;
  select * into c from public.custom_orders where order_id = p_order;
  if found then return c.stage; end if;
  select * into off from public.request_offers where listing_id = ord.listing_id and shop_id = ord.shop_id and status = 'accepted';
  if not found then raise exception 'not_custom_order'; end if;
  if ord.status::text in ('new', 'cancelled') then raise exception 'order_not_accepted'; end if;
  insert into public.custom_orders (order_id, offer_id, request_id, shop_id, stage, due_at)
    values (ord.id, off.id, off.request_id, ord.shop_id, case ord.status::text when 'shipped' then 'shipped' when 'completed' then 'completed' else 'confirmed' end,
            case when off.eta_days is not null then (ord.created_at at time zone 'utc')::date + off.eta_days end)
    on conflict (order_id) do nothing;
  insert into public.custom_order_events (order_id, stage, actor) select ord.id, stage, p_owner from public.custom_orders where order_id = ord.id;
  return (select stage from public.custom_orders where order_id = ord.id);
end $$;

create or replace function public.custom_order_set_stage(p_order uuid, p_owner uuid, p_stage text, p_note text) returns bigint
language plpgsql security definer set search_path = public as $$
declare c public.custom_orders; stages text[] := array['confirmed','preparation','in_production','finishing','quality_check','ready_to_ship','shipped','completed']; v_id bigint;
begin
  select * into c from public.custom_orders where order_id = p_order for update;
  if not found or not exists (select 1 from public.shops where id = c.shop_id and owner_id = p_owner) then raise exception 'not_owner'; end if;
  if array_position(stages, p_stage) is null or array_position(stages, p_stage) <= array_position(stages, c.stage) then raise exception 'invalid_stage'; end if;
  update public.custom_orders set stage = p_stage, updated_at = now() where order_id = p_order;
  insert into public.custom_order_events (order_id, stage, note, actor) values (p_order, p_stage, nullif(left(trim(coalesce(p_note, '')), 500), ''), p_owner) returning id into v_id;
  return v_id;
end $$;

create or replace function public.production_photo_add(p_order uuid, p_owner uuid, p_event bigint, p_path text, p_mime text, p_bytes integer) returns uuid
language plpgsql security definer set search_path = public as $$
declare c public.custom_orders; v_id uuid;
begin
  select * into c from public.custom_orders where order_id = p_order for update;
  if not found or not exists (select 1 from public.shops where id = c.shop_id and owner_id = p_owner) then raise exception 'not_owner'; end if;
  if (select count(*) from public.production_photos where order_id = p_order) >= 16 then raise exception 'too_many_files'; end if;
  insert into public.production_photos (order_id, event_id, path, mime, bytes) values (p_order, p_event, p_path, p_mime, p_bytes) returning id into v_id;
  return v_id;
end $$;

-- ===== automation bookkeeping: expire requests and offers (idempotent; matching and file cleanup run in the cron route)
create or replace function public.manufacturing_tick(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public as $$
declare rq integer; of1 integer; of2 integer;
begin
  with ex as (update public.requests r set status = 'expired', updated_at = p_now from public.request_ops o where o.request_id = r.id and r.status = 'open' and o.expires_at <= p_now returning r.id)
  update public.request_ops o set closed_reason = 'expired', updated_at = p_now from ex where o.request_id = ex.id;
  get diagnostics rq = row_count;
  update public.request_offers set status = 'declined', closed_reason = 'request_closed' where status = 'pending' and request_id in (select id from public.requests where status in ('expired', 'cancelled'));
  get diagnostics of1 = row_count;
  update public.request_offers set status = 'declined', closed_reason = 'expired' where status = 'pending' and valid_until is not null and valid_until <= p_now;
  get diagnostics of2 = row_count;
  return jsonb_build_object('requests_expired', rq, 'offers_closed_with_request', of1, 'offers_expired', of2);
end $$;

-- accept_request_offer: an expired offer can no longer be accepted (the rest of the already hardened function is untouched)
do $$
declare def text;
begin
  def := pg_get_functiondef('public.accept_request_offer(uuid)'::regprocedure);
  if position('Офертата е изтекла' in def) > 0 then return; end if;
  if position('if v_offer.status <> ''pending'' then' in def) = 0 then raise exception 'accept_request_offer has an unexpected definition'; end if;
  execute replace(def, 'if v_offer.status <> ''pending'' then', 'if v_offer.valid_until is not null and v_offer.valid_until < now() then raise exception ''Офертата е изтекла''; end if;' || E'\n  ' || 'if v_offer.status <> ''pending'' then');
end $$;

-- cron bookkeeping name
do $$
declare c record; t text[];
begin
  if to_regclass('public.billing_cron_runs') is null then return; end if;
  select array_agg(m[1]) into t from (select regexp_matches(pg_get_constraintdef(oid), '''([a-z_-]+)''', 'g') m from pg_constraint where conrelid = 'public.billing_cron_runs'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%task%') x;
  if t is null or 'manufacturing' = any (t) then return; end if;
  for c in select conname from pg_constraint where conrelid = 'public.billing_cron_runs'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%task%' loop
    execute format('alter table public.billing_cron_runs drop constraint %I', c.conname);
  end loop;
  execute format('alter table public.billing_cron_runs add constraint billing_cron_runs_task_check check (task in (%s))', (select string_agg(quote_literal(x), ', ') from unnest(t || array['manufacturing']) x));
end $$;

-- ===== RLS and grants: writes only through service_role (validated API / functions); reads limited to the parties
alter table public.shop_capabilities enable row level security;
alter table public.request_ops enable row level security;
alter table public.request_files enable row level security;
alter table public.request_matches enable row level security;
alter table public.request_offer_revisions enable row level security;
alter table public.request_offer_comments enable row level security;
alter table public.custom_orders enable row level security;
alter table public.custom_order_events enable row level security;
alter table public.production_photos enable row level security;
revoke all on public.shop_capabilities, public.request_ops, public.request_files, public.request_matches, public.request_offer_revisions, public.request_offer_comments,
  public.custom_orders, public.custom_order_events, public.production_photos from public, anon, authenticated;
grant select, insert, update, delete on public.shop_capabilities, public.request_ops, public.request_files, public.request_matches, public.request_offer_revisions, public.request_offer_comments,
  public.custom_orders, public.custom_order_events, public.production_photos to service_role;
grant usage, select on sequence public.custom_order_events_id_seq to service_role;
grant select on public.shop_capabilities to anon, authenticated;
grant select on public.request_ops, public.request_matches, public.request_offer_comments, public.custom_orders, public.custom_order_events to authenticated;
drop policy if exists capabilities_public on public.shop_capabilities;
create policy capabilities_public on public.shop_capabilities for select using ((accepts_custom and not admin_disabled) or public.shop_is_mine(shop_id));
drop policy if exists matches_own on public.request_matches;
create policy matches_own on public.request_matches for select to authenticated using (public.shop_is_mine(shop_id));
drop policy if exists request_ops_buyer on public.request_ops;
create policy request_ops_buyer on public.request_ops for select to authenticated using (exists (select 1 from public.requests r where r.id = request_id and r.buyer_id = auth.uid()));
drop policy if exists comments_parties on public.request_offer_comments;
create policy comments_parties on public.request_offer_comments for select to authenticated using (exists (select 1 from public.request_offers o where o.id = offer_id));
drop policy if exists custom_orders_parties on public.custom_orders;
create policy custom_orders_parties on public.custom_orders for select to authenticated using (public.shop_is_mine(shop_id) or exists (select 1 from public.orders o where o.id = order_id and o.buyer_id = auth.uid()));
drop policy if exists custom_events_parties on public.custom_order_events;
create policy custom_events_parties on public.custom_order_events for select to authenticated using (exists (select 1 from public.custom_orders c where c.order_id = custom_order_events.order_id));

revoke all on function public.request_ops_init(), public.request_offer_revise(), public.request_file_register(uuid, uuid, text, text, text, integer, text),
  public.request_offer_submit(uuid, uuid, numeric, integer, jsonb, numeric, integer, text, integer), public.request_offer_comment_add(uuid, uuid, text),
  public.custom_order_open(uuid, uuid), public.custom_order_set_stage(uuid, uuid, text, text), public.production_photo_add(uuid, uuid, bigint, text, text, integer),
  public.manufacturing_tick(timestamptz) from public, anon, authenticated;
grant execute on function public.request_file_register(uuid, uuid, text, text, text, integer, text), public.request_offer_submit(uuid, uuid, numeric, integer, jsonb, numeric, integer, text, integer),
  public.request_offer_comment_add(uuid, uuid, text), public.custom_order_open(uuid, uuid), public.custom_order_set_stage(uuid, uuid, text, text),
  public.production_photo_add(uuid, uuid, bigint, text, text, integer), public.manufacturing_tick(timestamptz) to service_role;

do $$
begin
  if exists (select 1 from storage.buckets where id in ('request-files', 'production-photos') and public) then raise exception 'Post-check failed: buckets must be private'; end if;
  if has_table_privilege('anon', 'public.request_files', 'select') or has_table_privilege('authenticated', 'public.request_files', 'select') or has_table_privilege('authenticated', 'public.custom_orders', 'insert')
     or has_function_privilege('authenticated', 'public.request_offer_submit(uuid, uuid, numeric, integer, jsonb, numeric, integer, text, integer)', 'execute') then raise exception 'Post-check failed: grants'; end if;
  if exists (select 1 from public.requests r where not exists (select 1 from public.request_ops o where o.request_id = r.id)) then raise exception 'Post-check failed: request_ops backfill'; end if;
end $$;
notify pgrst, 'reload schema';
commit;
