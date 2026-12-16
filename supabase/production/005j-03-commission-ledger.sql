-- Mission 005J Phase 2: T1 invoice/credit-note register, T2 commission ledger. LOCAL/SANDBOX ONLY: NOT applied to Production
-- (refuses the Production project without printingbg.allow_production='yes'). Additive; issues no real document: no tax regime is enabled,
-- no issuer is configured, nothing reads these tables yet. Every function is service_role only.
-- Semantics (D32): a credit is the invoice reduction; stripe_fee_refunded_cents is what Stripe really returned; unreturned_cents is owed but not yet returned.
-- Real Stripe Sandbox facts this design rests on (T9): on a direct charge the platform fee (application_fee_amount) is taken from the seller's
-- balance; a seller refund does NOT refund it unless refund_application_fee=true (Stripe then returns floor(cumulative share)); an explicit
-- fee refund beyond the unrefunded fee is rejected. The platform therefore settles commission refunds in its own ledger/credit notes, never by
-- initiating Stripe refunds (the Live key has no Refunds right and must not get one).
begin;
do $$
begin
  if current_setting('printingbg.supabase_project_ref', true) = 'gyzjiwuaczfjrkztwjzm'
     and coalesce(current_setting('printingbg.allow_production', true), '') <> 'yes' then
    raise exception 'Commission ledger is not approved for Production';
  end if;
  if to_regclass('public.shops') is null or to_regprocedure('public.append_only()') is null then
    raise exception 'Missing prerequisites (shops, 005j-00)';
  end if;
end $$;

-- ===== configurable tax regime and billing parties (all unconfirmed => empty/disabled)
create table if not exists public.tax_regimes (
  code text primary key check (code ~ '^[a-z0-9_]{2,40}$'),
  name text not null,
  vat_applies boolean not null,
  vat_rate_bps integer check (vat_rate_bps between 0 and 10000),
  legal_basis text,
  enabled boolean not null default false,
  note text,
  check (not vat_applies or vat_rate_bps is not null)
);
insert into public.tax_regimes(code, name, vat_applies, vat_rate_bps, note) values
  ('no_vat_unconfirmed', 'Без ДДС (непотвърден режим)', false, null, 'Placeholder until the accountant confirms the regime (D21). DISABLED.'),
  ('vat_standard_unconfirmed', 'ДДС по стандартна ставка (непотвърден режим)', true, 2000, 'Placeholder, rate not confirmed. DISABLED.')
on conflict (code) do nothing;
create table if not exists public.billing_settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
alter table public.billing_settings drop constraint if exists billing_settings_key_check;
alter table public.billing_settings add constraint billing_settings_key_check check (key in ('issuer', 'subscription_invoicing'));

-- ===== T2: commission ledger
create table if not exists public.commission_charges (
  charge_id text primary key check (charge_id ~ '^(ch|py)_[A-Za-z0-9]+$'),
  shop_id uuid not null references public.shops(id),
  order_id uuid,
  currency text not null default 'eur' check (currency ~ '^[a-z]{3}$'),
  charge_cents integer not null check (charge_cents > 0),
  commission_cents integer not null check (commission_cents >= 0 and commission_cents <= charge_cents),
  refunded_cents integer not null default 0 check (refunded_cents between 0 and charge_cents),
  stripe_fee_refunded_cents integer not null default 0 check (stripe_fee_refunded_cents between 0 and commission_cents),
  credited_cents integer not null default 0 check (credited_cents between 0 and commission_cents),
  reconcile_needed boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.commission_charges add column if not exists reconciled_at timestamptz;
alter table public.commission_charges add column if not exists unreturned_cents integer generated always as (greatest(credited_cents - stripe_fee_refunded_cents, 0)) stored;
create table if not exists public.commission_events (
  event_id text primary key,
  charge_id text not null references public.commission_charges(charge_id),
  kind text not null check (kind in ('accrual', 'refund', 'fee_refund', 'dispute_lost')),
  created_at timestamptz not null default now()
);
create table if not exists public.billing_documents (
  id uuid primary key default gen_random_uuid(),
  doc_type text not null check (doc_type in ('invoice', 'credit_note')),
  shop_id uuid not null references public.shops(id),
  related_document_id uuid references public.billing_documents(id),
  period_start date not null,
  period_end date not null check (period_end >= period_start),
  currency text not null default 'eur',
  status text not null default 'draft' check (status in ('draft', 'issued')),
  number text unique,
  source_ref text unique,
  tax_regime_code text references public.tax_regimes(code),
  net_cents integer not null default 0,
  vat_cents integer not null default 0,
  gross_cents integer not null default 0,
  issuer_snapshot jsonb,
  recipient_snapshot jsonb,
  issued_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'issued') = (number is not null and issued_at is not null)),
  check (doc_type <> 'credit_note' or related_document_id is not null)
);
alter table public.billing_documents add column if not exists source_ref text unique;
create index if not exists billing_documents_shop_idx on public.billing_documents(shop_id, created_at desc);
create table if not exists public.commission_entries (
  id bigserial primary key,
  charge_id text not null references public.commission_charges(charge_id),
  shop_id uuid not null references public.shops(id),
  entry_type text not null check (entry_type in ('accrual', 'credit')),
  amount_cents integer not null check ((entry_type = 'accrual' and amount_cents > 0) or (entry_type = 'credit' and amount_cents < 0)),
  event_id text not null,
  document_id uuid references public.billing_documents(id),
  created_at timestamptz not null default now(),
  unique (charge_id, entry_type, event_id)
);
create index if not exists commission_entries_open_idx on public.commission_entries(shop_id, created_at) where document_id is null;
create table if not exists public.billing_document_lines (
  document_id uuid not null references public.billing_documents(id),
  line_no integer not null,
  charge_id text,
  entry_id bigint,
  description text not null,
  amount_cents integer not null,
  primary key (document_id, line_no)
);
create table if not exists public.billing_number_sequences (series text not null, year integer not null, last_number integer not null default 0, primary key (series, year));

-- entries: append-only except one-time document assignment; documents: issued rows immutable, never deleted; lines immutable once the document is issued
create or replace function public.commission_entries_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'commission_entries is append-only'; end if;
  if new.document_id is null or old.document_id is not null
     or (new.id, new.charge_id, new.shop_id, new.entry_type, new.amount_cents, new.event_id, new.created_at) is distinct from
        (old.id, old.charge_id, old.shop_id, old.entry_type, old.amount_cents, old.event_id, old.created_at) then
    raise exception 'commission_entries is append-only (only the one-time document assignment is allowed)';
  end if;
  return new;
end $$;
drop trigger if exists commission_entries_guard on public.commission_entries;
create trigger commission_entries_guard before update or delete on public.commission_entries for each row execute function public.commission_entries_guard();
create or replace function public.billing_documents_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'issued' then raise exception 'issued documents are never deleted'; end if;
    return old;
  end if;
  if old.status = 'issued' then raise exception 'issued documents are immutable'; end if;
  return new;
end $$;
drop trigger if exists billing_documents_guard on public.billing_documents;
create trigger billing_documents_guard before update or delete on public.billing_documents for each row execute function public.billing_documents_guard();
create or replace function public.billing_lines_guard() returns trigger language plpgsql as $$
declare st text;
begin
  select status into st from public.billing_documents where id = coalesce(new.document_id, old.document_id);
  if st = 'issued' then raise exception 'lines of an issued document are immutable'; end if;
  return coalesce(new, old);
end $$;
drop trigger if exists billing_lines_guard on public.billing_document_lines;
create trigger billing_lines_guard before insert or update or delete on public.billing_document_lines for each row execute function public.billing_lines_guard();
drop trigger if exists commission_charges_no_delete on public.commission_charges;
create trigger commission_charges_no_delete before delete on public.commission_charges for each row execute function public.append_only();

-- rounding: half-up to the cent, the same rule as the commission itself (policy.ts orderAmounts)
create or replace function public.commission_round_share(p_commission integer, p_part integer, p_whole integer) returns integer
language sql immutable as $$ select ((p_commission::bigint * p_part * 2 + p_whole) / (2::bigint * p_whole))::integer $$;

create or replace function public.commission_accrue(p_charge text, p_shop uuid, p_order uuid, p_charge_cents integer, p_commission_cents integer, p_currency text, p_event text)
returns boolean language plpgsql security definer set search_path = public as $$
declare existing public.commission_charges;
begin
  insert into public.commission_charges(charge_id, shop_id, order_id, currency, charge_cents, commission_cents)
    values (p_charge, p_shop, p_order, lower(p_currency), p_charge_cents, p_commission_cents) on conflict (charge_id) do nothing;
  select * into existing from public.commission_charges where charge_id = p_charge for update;
  if existing.shop_id <> p_shop or existing.charge_cents <> p_charge_cents or existing.commission_cents <> p_commission_cents then
    raise exception 'conflicting accrual for charge %', p_charge;
  end if;
  insert into public.commission_events(event_id, charge_id, kind) values (p_event, p_charge, 'accrual') on conflict do nothing;
  -- one accrual per charge, whichever event (checkout.completed / async_payment_succeeded / retry) reports it first
  if p_commission_cents > 0 and not exists (select 1 from public.commission_entries where charge_id = p_charge and entry_type = 'accrual') then
    insert into public.commission_entries(charge_id, shop_id, entry_type, amount_cents, event_id) values (p_charge, p_shop, 'accrual', p_commission_cents, p_event);
    return true;
  end if;
  return false;
end $$;

-- refunds, fee refunds and lost disputes all go through one function (cumulative values; replay-safe; row-locked)
create or replace function public.commission_apply(p_charge text, p_refunded_cents integer, p_stripe_fee_refunded_cents integer, p_kind text, p_event text)
returns integer language plpgsql security definer set search_path = public as $$
declare c public.commission_charges; refunded integer; fee_refunded integer; target integer; owed integer; delta integer;
begin
  if p_kind not in ('refund', 'fee_refund', 'dispute_lost') then raise exception 'invalid kind'; end if;
  select * into c from public.commission_charges where charge_id = p_charge for update;
  if not found then raise exception 'unknown charge %', p_charge; end if;
  insert into public.commission_events(event_id, charge_id, kind) values (p_event, p_charge, p_kind) on conflict do nothing;
  if not found then return 0; end if;  -- replayed event: nothing changes (idempotent)
  -- cumulative inputs only ever grow (a stale or out-of-order event cannot lower them) and are capped at the charge / the fee
  refunded := least(c.charge_cents, greatest(c.refunded_cents, case when p_kind = 'dispute_lost' then c.charge_cents else coalesce(p_refunded_cents, 0) end));
  fee_refunded := least(c.commission_cents, greatest(c.stripe_fee_refunded_cents, coalesce(p_stripe_fee_refunded_cents, 0)));
  target := public.commission_round_share(c.commission_cents, refunded, c.charge_cents);
  -- The INVOICE must show the full reduction (target). Whether the money already went back is a separate fact:
  --   stripe_fee_refunded_cents = commission Stripe really returned to the seller (reported by Stripe, never assumed)
  --   unreturned_cents          = credited but NOT returned by Stripe: the platform still owes this to the seller (generated column)
  owed := target;
  delta := owed - c.credited_cents;
  if delta > 0 then
    insert into public.commission_entries(charge_id, shop_id, entry_type, amount_cents, event_id) values (c.charge_id, c.shop_id, 'credit', -delta, p_event);
  end if;
  update public.commission_charges set refunded_cents = refunded, stripe_fee_refunded_cents = fee_refunded,
    credited_cents = c.credited_cents + greatest(delta, 0),
    reconcile_needed = c.reconcile_needed or (fee_refunded > c.credited_cents + greatest(delta, 0))  -- Stripe returned more than we credit: a human looks
  where charge_id = c.charge_id;
  return greatest(delta, 0);
end $$;

-- ===== T1: numbering and issuing (gapless per series and year, atomic with the status change)
create or replace function public.billing_issue_document(p_document uuid, p_regime text, p_recipient jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare d public.billing_documents; reg public.tax_regimes; issuer jsonb; net integer; vat integer := 0; yr integer := extract(year from now())::integer; n integer; v_series text; num text;
begin
  select * into d from public.billing_documents where id = p_document for update;
  if not found then raise exception 'unknown document'; end if;
  if d.status <> 'draft' then raise exception 'document already issued'; end if;
  -- D33: a platform subscription is invoiced by Stripe unless the owner decides otherwise; the register never issues a second invoice for the same charge
  if d.source_ref is not null and coalesce((select value->>'source' from public.billing_settings where key = 'subscription_invoicing'), 'stripe') <> 'register' then
    raise exception 'subscription_invoiced_by_stripe';
  end if;
  select * into reg from public.tax_regimes where code = p_regime and enabled;
  if not found then raise exception 'regime_not_enabled'; end if;
  select value into issuer from public.billing_settings where key = 'issuer';
  if issuer is null then raise exception 'issuer_not_configured'; end if;
  if p_recipient is null or coalesce(p_recipient->>'name', '') = '' then raise exception 'recipient_incomplete'; end if;
  select coalesce(sum(amount_cents), 0) into net from public.billing_document_lines where document_id = d.id;
  if d.doc_type = 'invoice' and net <= 0 then raise exception 'nothing_to_invoice'; end if;
  if d.doc_type = 'credit_note' and net >= 0 then raise exception 'credit_note_must_be_negative'; end if;
  if reg.vat_applies then vat := (case when net < 0 then -1 else 1 end) * (((abs(net)::bigint * reg.vat_rate_bps * 2 + 10000) / 20000))::integer; end if;
  v_series := case d.doc_type when 'invoice' then 'INV' else 'CN' end;
  insert into public.billing_number_sequences(series, year, last_number) values (v_series, yr, 1)
    on conflict (series, year) do update set last_number = public.billing_number_sequences.last_number + 1 returning last_number into n;
  num := v_series || '-' || yr || '-' || lpad(n::text, 6, '0');
  update public.billing_documents set status = 'issued', number = num, issued_at = now(), tax_regime_code = reg.code, net_cents = net, vat_cents = vat,
    gross_cents = net + vat, issuer_snapshot = issuer, recipient_snapshot = p_recipient where id = d.id;
  return num;
end $$;

-- builds one draft per call for a shop/period: accruals (and credits whose accrual is not invoiced yet) go on the invoice;
-- credits for accruals already on an ISSUED invoice go on a credit note linked to that invoice. Entries are claimed by the document once.
create or replace function public.billing_commission_draft(p_shop uuid, p_start date, p_end date) returns uuid[]
language plpgsql security definer set search_path = public as $$
declare inv uuid; cn uuid; r record; ln integer; ids uuid[] := '{}'; src uuid;
begin
  perform 1 from public.shops where id = p_shop for update;
  for r in
    select e.id, e.charge_id, e.entry_type, e.amount_cents,
      (select a.document_id from public.commission_entries a where a.charge_id = e.charge_id and a.entry_type = 'accrual' limit 1) as accrual_doc
    from public.commission_entries e
    where e.shop_id = p_shop and e.document_id is null and e.created_at < (p_end + 1)
    order by e.id for update of e
  loop
    if r.entry_type = 'credit' and r.accrual_doc is not null
       and exists (select 1 from public.billing_documents b where b.id = r.accrual_doc and b.status = 'issued') then
      src := r.accrual_doc;
      select id into cn from public.billing_documents where doc_type = 'credit_note' and status = 'draft' and related_document_id = src and shop_id = p_shop limit 1;
      if cn is null then
        insert into public.billing_documents(doc_type, shop_id, related_document_id, period_start, period_end) values ('credit_note', p_shop, src, p_start, p_end) returning id into cn;
        ids := ids || cn;
      end if;
      select coalesce(max(line_no), 0) + 1 into ln from public.billing_document_lines where document_id = cn;
      insert into public.billing_document_lines values (cn, ln, r.charge_id, r.id, 'Кредитно известие към комисионна за ' || r.charge_id, r.amount_cents);
      update public.commission_entries set document_id = cn where id = r.id;
    else
      if inv is null then
        insert into public.billing_documents(doc_type, shop_id, period_start, period_end) values ('invoice', p_shop, p_start, p_end) returning id into inv;
        ids := ids || inv;
      end if;
      select coalesce(max(line_no), 0) + 1 into ln from public.billing_document_lines where document_id = inv;
      insert into public.billing_document_lines values (inv, ln, r.charge_id, r.id, case r.entry_type when 'accrual' then 'Комисионна за ' else 'Корекция на комисионна за ' end || r.charge_id, r.amount_cents);
      update public.commission_entries set document_id = inv where id = r.id;
    end if;
  end loop;
  return ids;
end $$;

-- privileges: nothing here is reachable from a browser role
alter table public.tax_regimes enable row level security; alter table public.billing_settings enable row level security;
alter table public.commission_charges enable row level security; alter table public.commission_events enable row level security;
alter table public.commission_entries enable row level security; alter table public.billing_documents enable row level security;
alter table public.billing_document_lines enable row level security; alter table public.billing_number_sequences enable row level security;
revoke all on public.tax_regimes, public.billing_settings, public.commission_charges, public.commission_events, public.commission_entries,
  public.billing_documents, public.billing_document_lines, public.billing_number_sequences from anon, authenticated;
revoke usage, select on sequence public.commission_entries_id_seq from anon, authenticated;
grant all on public.tax_regimes, public.billing_settings, public.commission_charges, public.commission_events, public.commission_entries,
  public.billing_documents, public.billing_document_lines, public.billing_number_sequences to service_role;
grant usage, select on sequence public.commission_entries_id_seq to service_role;
revoke all on function public.commission_round_share(integer, integer, integer), public.commission_accrue(text, uuid, uuid, integer, integer, text, text),
  public.commission_apply(text, integer, integer, text, text), public.billing_issue_document(uuid, text, jsonb), public.billing_commission_draft(uuid, date, date) from public, anon, authenticated;
grant execute on function public.commission_round_share(integer, integer, integer), public.commission_accrue(text, uuid, uuid, integer, integer, text, text),
  public.commission_apply(text, integer, integer, text, text), public.billing_issue_document(uuid, text, jsonb), public.billing_commission_draft(uuid, date, date) to service_role;
commit;
