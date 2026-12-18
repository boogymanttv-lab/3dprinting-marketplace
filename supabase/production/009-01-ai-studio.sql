-- Additive Studio metadata; private request-files bucket is reused.
begin;
set local lock_timeout = '3s';
do $$ begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm' then
    raise exception 'Unexpected project';
  end if;
end $$;

create table public.studio_projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '' check (char_length(description)<=2000),
  mode text not null check (mode in ('draft','upload','parametric','text','image')),
  settings jsonb not null default '{}' check (jsonb_typeof(settings)='object' and pg_column_size(settings)<=8192),
  path text unique, ext text check (ext in ('stl','obj','3mf','step','stp','png','jpg','webp')),
  bytes integer not null default 0 check (bytes between 0 and 26214400),
  moderation text not null default 'pending' check (moderation in ('pending','approved','rejected')),
  state text not null default 'draft' check (state in ('draft','pending','ready')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check ((state='draft' and path is null and ext is null and bytes=0) or
         (state in ('pending','ready') and path is not null and ext is not null and bytes>0))
);
create index studio_projects_owner on public.studio_projects(owner_id,updated_at desc);
alter table public.studio_projects enable row level security;
revoke all on public.studio_projects from public,anon,authenticated;
grant select on public.studio_projects to authenticated;
grant all on public.studio_projects to service_role;
create policy studio_own_read on public.studio_projects for select to authenticated using (owner_id=auth.uid());

alter table public.request_files add column studio_project_id uuid references public.studio_projects(id);
create function public.studio_allocate(p_owner uuid,p_title text,p_description text,p_mode text,p_settings jsonb,p_ext text,p_bytes integer)
returns public.studio_projects language plpgsql security definer set search_path=pg_catalog,public as $$
declare v public.studio_projects; k uuid := gen_random_uuid(); n bigint; total bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text,0));
  select count(*),coalesce(sum(bytes),0) into n,total from public.studio_projects where owner_id=p_owner;
  if n>=50 or total+coalesce(p_bytes,0)>104857600 then raise exception 'studio_quota'; end if;
  if p_ext is not null and (p_ext not in ('stl','obj','3mf','step','stp','png','jpg','webp') or p_bytes not between 16 and 26214400
    or (p_ext in ('png','jpg','webp') and p_bytes>5242880)) then raise exception 'studio_file'; end if;
  insert into public.studio_projects(id,owner_id,title,description,mode,settings,path,ext,bytes,state)
  values(k,p_owner,left(p_title,120),left(coalesce(p_description,''),2000),p_mode,coalesce(p_settings,'{}'),
    case when p_ext is not null then 'studio/'||p_owner||'/'||k||'.'||p_ext end,p_ext,coalesce(p_bytes,0),
    case when p_ext is null then 'draft' else 'pending' end) returning * into v;
  return v;
end $$;
create function public.studio_attach_request(p_request uuid,p_project uuid,p_owner uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare p public.studio_projects; f uuid;
begin
  select * into p from public.studio_projects where id=p_project and owner_id=p_owner and state='ready' and moderation<>'rejected' for update;
  if not found or p.ext not in ('stl','obj','3mf','step','stp') then raise exception 'studio_not_found'; end if;
  select id into f from public.request_files where request_id=p_request and studio_project_id=p_project and owner_id=p_owner;
  if found then return f; end if;
  f:=public.request_file_register(p_request,p_owner,'model',p.ext,left(p.title,100)||'.'||p.ext,p.bytes,
    'studio-link/'||p_request||'/'||p.id||'.'||p.ext);
  update public.request_files set state='ready',studio_project_id=p.id where id=f;
  return f;
end $$;
revoke all on function public.studio_allocate(uuid,text,text,text,jsonb,text,integer),public.studio_attach_request(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.studio_allocate(uuid,text,text,text,jsonb,text,integer),public.studio_attach_request(uuid,uuid,uuid) to service_role;

create table public.studio_provider_settings (
  provider text primary key check (provider='meshy'), enabled boolean not null default false,
  budget_cents integer not null default 0 check (budget_cents>=0),
  daily_cents integer not null default 0 check (daily_cents>=0),
  monthly_cents integer not null default 0 check (monthly_cents>=0),
  price_cents integer check (price_cents>0), provider_cost_cents integer check (provider_cost_cents>=0),
  updated_at timestamptz not null default now()
);
insert into public.studio_provider_settings(provider) values('meshy');
create table public.studio_operations (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.studio_projects(id), provider text not null check(provider='meshy'),
  request_key uuid not null, payment_intent_id text unique, provider_task text unique,
  provider_progress integer check (provider_progress between 0 and 100), result_path text,
  result_claimed boolean not null default false, state text not null check (state in ('reserved','running','succeeded','failed')),
  price_cents integer check (price_cents>0), cost_cents integer check (cost_cents>=0),
  created_at timestamptz not null default now(), unique(owner_id,request_key)
);
alter table public.studio_provider_settings enable row level security;
alter table public.studio_operations enable row level security;
revoke all on public.studio_provider_settings,public.studio_operations from public,anon,authenticated;
grant all on public.studio_provider_settings,public.studio_operations to service_role;

-- Server verifies a matching successful Stripe payment before calling this.
-- Failed tasks remain counted until an operator reconciles provider costs.
create function public.studio_reserve_operation(p_owner uuid,p_project uuid,p_key uuid,p_payment text,p_price integer)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare cfg public.studio_provider_settings; existing public.studio_operations; used_total bigint; used_day bigint; used_month bigint; result uuid;
begin
  select * into cfg from public.studio_provider_settings where provider='meshy' for update;
  select * into existing from public.studio_operations where owner_id=p_owner and request_key=p_key;
  if found then
    if existing.payment_intent_id is distinct from p_payment or existing.project_id is distinct from p_project then raise exception 'studio_conflict'; end if;
    return existing.id;
  end if;
  if cfg.provider is null or not cfg.enabled or p_price is null or cfg.price_cents is null or cfg.price_cents<>p_price
     or cfg.provider_cost_cents is null or cfg.provider_cost_cents<=0 or cfg.price_cents<=cfg.provider_cost_cents
     or p_payment is null or p_payment !~ '^pi_[A-Za-z0-9]+$' then raise exception 'studio_disabled'; end if;
  if not exists(select 1 from public.studio_projects where id=p_project and owner_id=p_owner and moderation<>'rejected') then raise exception 'studio_not_found'; end if;
  select coalesce(sum(cost_cents),0),coalesce(sum(cost_cents) filter(where created_at>=date_trunc('day',now())),0),
    coalesce(sum(cost_cents) filter(where created_at>=date_trunc('month',now())),0)
    into used_total,used_day,used_month from public.studio_operations where provider='meshy';
  if used_total+cfg.provider_cost_cents>cfg.budget_cents or used_day+cfg.provider_cost_cents>cfg.daily_cents
     or used_month+cfg.provider_cost_cents>cfg.monthly_cents then raise exception 'studio_budget'; end if;
  insert into public.studio_operations(owner_id,project_id,provider,request_key,payment_intent_id,state,price_cents,cost_cents)
    values(p_owner,p_project,'meshy',p_key,p_payment,'reserved',cfg.price_cents,cfg.provider_cost_cents) returning id into result;
  return result;
end $$;
create function public.studio_claim_operation(p_id uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  update public.studio_operations set state='running' where id=p_id and state='reserved';
  return found;
end $$;
revoke all on function public.studio_reserve_operation(uuid,uuid,uuid,text,integer),public.studio_claim_operation(uuid) from public,anon,authenticated;
grant execute on function public.studio_reserve_operation(uuid,uuid,uuid,text,integer),public.studio_claim_operation(uuid) to service_role;

create policy studio_storage_private on storage.objects as restrictive for all to anon,authenticated
  using (bucket_id<>'request-files' or name not like 'studio/%')
  with check (bucket_id<>'request-files' or name not like 'studio/%');
notify pgrst, 'reload schema';
commit;
