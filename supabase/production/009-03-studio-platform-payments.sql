-- Additive. Apply after 009-01 and 009-02, with separate Production approval.
begin;
set local lock_timeout='3s';
do $$ begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm' then
    raise exception 'Unexpected project';
  end if;
end $$;

create table public.studio_price_tiers (
  tier text primary key check(tier in ('standard','premium','ultra')),
  label text not null check(length(label) between 1 and 60),
  enabled boolean not null default false,
  price_cents integer check(price_cents between 50 and 9999999),
  model text not null default 'meshy-7.5' check(model in ('meshy-7.5','meshy-7.1')),
  resolution text not null default 'standard' check(resolution in ('standard','2k','4k')),
  texture boolean not null default true,
  texture_resolution text not null default '2k' check(texture_resolution in ('2k','4k','8k')),
  max_credits integer check(max_credits between 1 and 1000),
  cost_cents integer check(cost_cents>0),
  updated_at timestamptz not null default now()
);
insert into public.studio_price_tiers(tier,label) values ('standard','Standard'),('premium','Premium'),('ultra','Ultra');

-- Platform sales, separate from seller/Connect charges. Monetary values are EUR cents.
create table public.studio_purchases (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id),
  project_id uuid not null references public.studio_projects(id),
  request_key uuid not null,
  tier text not null references public.studio_price_tiers(tier),
  label text not null,
  options jsonb not null,
  price_cents integer not null check(price_cents>=50),
  reserved_cents integer not null check(reserved_cents>0),
  max_credits integer not null check(max_credits>0),
  state text not null default 'checkout_pending' check(state in
    ('checkout_pending','expired','paid','dispatching','running','fulfilled','failed','review','refund_pending','refunded')),
  session_id text unique, payment_intent_id text unique, charge_id text unique,
  operation_id uuid unique references public.studio_operations(id),
  stripe_fee_cents integer check(stripe_fee_cents>=0), balance_transaction_id text,
  refund_id text unique, refunded_cents integer not null default 0 check(refunded_cents>=0 and refunded_cents<=price_cents),
  refund_status text, dispute_id text, dispute_status text, failure_code text, paid_at timestamptz,
  consent_at timestamptz not null default now(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(owner_id,request_key)
);
create index studio_purchases_due on public.studio_purchases(state,created_at);
create index studio_purchases_owner on public.studio_purchases(owner_id,created_at desc);
alter table public.studio_price_tiers enable row level security;
alter table public.studio_purchases enable row level security;
revoke all on public.studio_price_tiers,public.studio_purchases from public,anon,authenticated;
grant all on public.studio_price_tiers,public.studio_purchases to service_role;

-- Reuse the document register for unissued platform drafts. Existing shop documents remain unchanged.
alter table public.billing_documents alter column shop_id drop not null;
alter table public.billing_documents add column studio_purchase_id uuid references public.studio_purchases(id),
  add constraint billing_document_owner check ((shop_id is not null) <> (studio_purchase_id is not null));
create unique index billing_studio_invoice_once on public.billing_documents(studio_purchase_id)
  where studio_purchase_id is not null and doc_type='invoice';
create unique index billing_studio_credit_once on public.billing_documents(studio_purchase_id)
  where studio_purchase_id is not null and doc_type='credit_note';
-- The existing invoice worker must never issue a Studio document automatically.
create function public.studio_document_issue_guard() returns trigger language plpgsql set search_path=pg_catalog,public as $$
declare p public.studio_purchases;
begin
  if new.studio_purchase_id is not null and new.status='issued' then
    select * into p from public.studio_purchases where id=new.studio_purchase_id;
    if current_setting('printingbg.studio_document_issue_approved',true) is distinct from 'true'
      or p.id is null or (new.doc_type='invoice' and new.gross_cents<>p.price_cents)
      or (new.doc_type='credit_note' and (p.refunded_cents<=0 or new.gross_cents<>-p.refunded_cents))
      then raise exception 'studio_document_approval_required'; end if;
  end if;
  return new;
end $$;
create trigger studio_document_issue_guard before insert or update on public.billing_documents
  for each row execute function public.studio_document_issue_guard();
create function public.studio_credit_draft(p_id uuid) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare d public.billing_documents;
begin
  if not exists(select 1 from public.studio_purchases where id=p_id and refunded_cents>0) then return; end if;
  select * into d from public.billing_documents where studio_purchase_id=p_id and doc_type='invoice' and status='issued';
  if d.id is null then return; end if;
  insert into public.billing_documents(doc_type,studio_purchase_id,related_document_id,period_start,period_end)
    values('credit_note',p_id,d.id,current_date,current_date) on conflict do nothing;
end $$;
revoke all on function public.studio_document_issue_guard(),public.studio_credit_draft(uuid) from public,anon,authenticated;
grant execute on function public.studio_credit_draft(uuid) to service_role;

create function public.studio_purchase_reserve(p_owner uuid,p_project uuid,p_key uuid,p_tier text,p_formats text[])
returns public.studio_purchases language plpgsql security definer set search_path=pg_catalog,public as $$
declare cfg public.studio_provider_settings; t public.studio_price_tiers; p public.studio_projects;
  r public.studio_purchases; used bigint; daily bigint; monthly bigint; active bigint; n bigint; opts jsonb;
begin
  select * into cfg from public.studio_provider_settings where provider='meshy' for update;
  select * into r from public.studio_purchases where owner_id=p_owner and request_key=p_key;
  if found then
    if r.project_id<>p_project or r.tier<>p_tier or r.options->'formats'<>to_jsonb(p_formats) then raise exception 'studio_conflict'; end if;
    return r;
  end if;
  select * into t from public.studio_price_tiers where tier=p_tier;
  select * into p from public.studio_projects where id=p_project and owner_id=p_owner and archived_at is null;
  if p.id is null or p.moderation='rejected' or p.mode not in ('text','image')
    or (p.mode='text' and (length(trim(p.description)) not between 1 and 800))
    or (p.mode='image' and (p.state<>'ready' or p.ext not in ('png','jpg','webp'))) then raise exception 'studio_project'; end if;
  if cfg.provider is null or not cfg.enabled or t.tier is null or not t.enabled or t.price_cents is null
    or t.cost_cents is null or t.max_credits is null or t.max_credits < (20 + (case when t.texture then 10 + (case when t.texture_resolution='8k' then 5 else 0 end) else 0 end) + (case when t.resolution='standard' then 0 else 5 end)) or (p.mode=any(cfg.allowed_modes)) is not true
    or (t.model=any(cfg.allowed_models)) is not true or cfg.user_daily_limit<=0 or cfg.max_concurrent<=0
    or cfg.budget_cents<=0 or cfg.daily_cents<=0 or cfg.monthly_cents<=0 then raise exception 'studio_disabled'; end if;
  if p_formats is null or cardinality(p_formats) not between 1 and 4 or not ('glb'=any(p_formats))
    or not (p_formats <@ array['glb','stl','3mf','fbx']::text[])
    or cardinality(p_formats)<>(select count(distinct x) from unnest(p_formats) x) then raise exception 'studio_formats'; end if;
  -- Legacy reservations are included once; new operations are counted through purchases.
  with entries as (
    select reserved_cents as cost,created_at from public.studio_purchases where state<>'expired'
    union all
    select coalesce(o.reserved_cents,o.cost_cents,0),o.created_at from public.studio_operations o
      where o.provider='meshy' and not exists(select 1 from public.studio_purchases s where s.operation_id=o.id)
  ) select coalesce(sum(cost),0),coalesce(sum(cost) filter(where created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC'),0),
    coalesce(sum(cost) filter(where created_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC'),0)
    into used,daily,monthly from entries;
  select count(*) into active from public.studio_purchases where state in ('checkout_pending','paid','dispatching','running','review');
  select count(*) into n from public.studio_purchases where owner_id=p_owner and state<>'expired'
    and created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC';
  if used+t.cost_cents>cfg.budget_cents or daily+t.cost_cents>cfg.daily_cents or monthly+t.cost_cents>cfg.monthly_cents
    or active>=cfg.max_concurrent or n>=cfg.user_daily_limit then raise exception 'studio_budget'; end if;
  opts:=jsonb_build_object('model',t.model,'texture',t.texture,'textureResolution',t.texture_resolution,'resolution',t.resolution,'formats',to_jsonb(p_formats));
  insert into public.studio_purchases(owner_id,project_id,request_key,tier,label,options,price_cents,reserved_cents,max_credits)
    values(p_owner,p_project,p_key,t.tier,t.label,opts,t.price_cents,t.cost_cents,t.max_credits) returning * into r;
  return r;
end $$;

-- Called only after the platform webhook signature and Stripe objects have been verified.
create function public.studio_purchase_confirm(p_id uuid,p_session text,p_intent text,p_charge text,p_amount integer,
  p_fee integer,p_balance text)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.studio_purchases; op uuid;
begin
  select * into r from public.studio_purchases where id=p_id for update;
  if r.id is null or r.price_cents<>p_amount or (r.session_id is not null and r.session_id<>p_session)
    or (r.payment_intent_id is not null and r.payment_intent_id<>p_intent) then raise exception 'studio_payment_mismatch'; end if;
  if r.operation_id is not null then return r.operation_id; end if;
  if r.state<>'checkout_pending' then
    update public.studio_purchases set state='review',failure_code='late_payment',updated_at=now(),
      payment_intent_id=p_intent,charge_id=p_charge,session_id=p_session,paid_at=now() where id=p_id;
    return null;
  end if;
  insert into public.studio_operations(owner_id,project_id,provider,request_key,payment_intent_id,state,price_cents,cost_cents,
    reserved_cents,generation_options) values(r.owner_id,r.project_id,'meshy',r.request_key,p_intent,'reserved',
    r.price_cents,r.reserved_cents,r.reserved_cents,r.options) returning id into op;
  -- Draft only: no tax, recipient, numbering, or email is inferred.
  insert into public.billing_documents(doc_type,studio_purchase_id,period_start,period_end)
    values('invoice',p_id,current_date,current_date);
  update public.studio_purchases set state='paid',session_id=p_session,payment_intent_id=p_intent,charge_id=p_charge,
    operation_id=op,stripe_fee_cents=p_fee,balance_transaction_id=p_balance,paid_at=now(),updated_at=now() where id=p_id;
  return op;
end $$;
create function public.studio_purchase_claim(p_id uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare op uuid;
begin
  update public.studio_purchases set state='dispatching',updated_at=now() where id=p_id and state='paid' returning operation_id into op;
  if op is null then return false; end if;
  update public.studio_operations set state='running' where id=op and state='reserved';
  if not found then raise exception 'studio_claim'; end if;
  return true;
end $$;
revoke all on function public.studio_purchase_reserve(uuid,uuid,uuid,text,text[]),
  public.studio_purchase_confirm(uuid,text,text,text,integer,integer,text),public.studio_purchase_claim(uuid) from public,anon,authenticated;
grant execute on function public.studio_purchase_reserve(uuid,uuid,uuid,text,text[]),
  public.studio_purchase_confirm(uuid,text,text,text,integer,integer,text),public.studio_purchase_claim(uuid) to service_role;
notify pgrst,'reload schema';
commit;
