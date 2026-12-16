-- Mission 005J Phase 3: flow switches, subscription invoice drafts (D22), invoice e-mail queue. LOCAL/SANDBOX ONLY: NOT applied to Production.
-- Requires 005j-00, 005j-03. Both switches are OFF; nothing is issued, mailed or recorded while they are off.
begin;
do $$
begin
  if current_setting('printingbg.supabase_project_ref', true) = 'gyzjiwuaczfjrkztwjzm'
     and coalesce(current_setting('printingbg.allow_production', true), '') <> 'yes' then
    raise exception 'Invoicing flow is not approved for Production';
  end if;
  if to_regprocedure('public.billing_commission_draft(uuid, date, date)') is null or to_regclass('public.legal_rules') is null then
    raise exception 'Missing prerequisites 005j-00 / 005j-03';
  end if;
end $$;

insert into public.legal_rules(key, enabled, description) values
  ('commission_ledger', false, 'Webhook writes commissions/refunds/disputes to the ledger. Needs 005j-03 applied.'),
  ('commission_invoicing', false, 'Monthly invoice/credit-note generation and e-mail. Needs a confirmed tax regime, issuer and numbering (accountant).')
on conflict (key) do nothing;

-- D22: subscription charges of the platform (paid Stripe invoices) become draft invoice documents, idempotent per Stripe invoice id.
create or replace function public.billing_subscription_draft(p_shop uuid, p_stripe_invoice text, p_amount_cents integer, p_start date, p_end date, p_description text)
returns uuid language plpgsql security definer set search_path = public as $$
declare d uuid;
begin
  if p_stripe_invoice !~ '^in_[A-Za-z0-9]+$' or p_amount_cents <= 0 or p_end < p_start then raise exception 'invalid subscription invoice'; end if;
  select id into d from public.billing_documents where source_ref = p_stripe_invoice;
  if d is not null then return d; end if;
  -- no register document for a subscription charge unless the owner chose the register as the invoice source (otherwise Stripe invoices it)
  if coalesce((select value->>'source' from public.billing_settings where key = 'subscription_invoicing'), 'stripe') <> 'register' then return null; end if;
  insert into public.billing_documents(doc_type, shop_id, period_start, period_end, source_ref) values ('invoice', p_shop, p_start, p_end, p_stripe_invoice)
    on conflict (source_ref) do nothing returning id into d;
  if d is null then select id into d from public.billing_documents where source_ref = p_stripe_invoice; return d; end if;
  insert into public.billing_document_lines values (d, 1, null, null, left(coalesce(p_description, 'Абонамент'), 200), p_amount_cents);
  return d;
end $$;

-- e-mail queue for issued documents (one row per document; the documents table itself is immutable once issued)
create table if not exists public.billing_document_emails (
  document_id uuid primary key references public.billing_documents(id),
  to_email text not null check (length(to_email) between 3 and 254),
  state text not null default 'pending' check (state in ('pending', 'sent', 'failed', 'held')),
  attempts integer not null default 0,
  hold_until timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.billing_document_emails enable row level security;
revoke all on public.billing_document_emails from anon, authenticated;
grant all on public.billing_document_emails to service_role;
-- D33: archive of the generated PDF of every issued document (immutable; the hash proves the stored bytes are the ones that were issued)
create table if not exists public.billing_document_files (
  document_id uuid primary key references public.billing_documents(id),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  pdf bytea not null check (length(pdf) between 100 and 5000000),
  created_at timestamptz not null default now()
);
drop trigger if exists billing_document_files_immutable on public.billing_document_files;
create trigger billing_document_files_immutable before update or delete on public.billing_document_files for each row execute function public.append_only();
alter table public.billing_document_files enable row level security;
revoke all on public.billing_document_files from anon, authenticated;
grant select, insert on public.billing_document_files to service_role;
revoke all on function public.billing_subscription_draft(uuid, text, integer, date, date, text) from public, anon, authenticated;
grant execute on function public.billing_subscription_draft(uuid, text, integer, date, date, text) to service_role;
commit;
