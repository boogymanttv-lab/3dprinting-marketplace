-- Additive referral reporting. No historical visits are inferred.
begin;
create table public.growth_referral_visits_daily (
  referrer_id uuid not null references public.growth_referral_codes(user_id) on delete cascade,
  day date not null,
  source text not null check (source in ('personal','shop')),
  visits bigint not null check (visits > 0),
  conversions bigint not null default 0 check (conversions >= 0 and conversions <= visits),
  primary key (referrer_id, day, source)
);
-- Short-lived, aggregate abuse ceiling. No visitor identifiers are stored.
create table public.growth_referral_visit_buckets (
  referrer_id uuid not null references public.growth_referral_codes(user_id) on delete cascade,
  minute timestamptz not null,
  hits integer not null check (hits between 1 and 121),
  primary key (referrer_id, minute)
);
create index growth_referral_buckets_minute_idx on public.growth_referral_visit_buckets(minute);
-- Random, single-use tab tokens link a consented visit to an opted-in signup
-- for at most 24 hours. They contain no account identifier.
create table public.growth_referral_visit_tokens (
  token uuid primary key,
  referrer_id uuid not null references public.growth_referral_codes(user_id) on delete cascade,
  day date not null, source text not null check (source in ('personal','shop')),
  created_at timestamptz not null default now()
);
create index growth_referral_tokens_age_idx on public.growth_referral_visit_tokens(created_at);
alter table public.growth_referral_visits_daily enable row level security;
alter table public.growth_referral_visit_buckets enable row level security;
alter table public.growth_referral_visit_tokens enable row level security;
revoke all on public.growth_referral_visits_daily, public.growth_referral_visit_buckets, public.growth_referral_visit_tokens from public, anon, authenticated;
grant all on public.growth_referral_visits_daily, public.growth_referral_visit_buckets, public.growth_referral_visit_tokens to service_role;

create function public.growth_record_referral_view(p_code text, p_shop text, p_viewer uuid, p_token uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid; n integer; t timestamptz := date_trunc('minute', now());
begin
  if p_token is null or p_code is null or p_code !~ '^[a-f0-9]{32}$' then return false; end if;
  select user_id into v_owner from public.growth_referral_codes where code=p_code and enabled;
  if v_owner is null or v_owner=p_viewer then return false; end if;
  if p_shop is not null and not exists(select 1 from public.shops s where s.slug=p_shop and s.owner_id=v_owner and s.is_active) then return false; end if;
  delete from public.growth_referral_visit_buckets where minute < t - interval '1 day';
  delete from public.growth_referral_visit_tokens where created_at < now() - interval '24 hours';
  insert into public.growth_referral_visit_buckets(referrer_id,minute,hits) values(v_owner,t,1)
    on conflict(referrer_id,minute) do update set hits=least(121,public.growth_referral_visit_buckets.hits+1) returning hits into n;
  if n > 120 then return false; end if;
  insert into public.growth_referral_visit_tokens(token,referrer_id,day,source)
    values(p_token,v_owner,(now() at time zone 'utc')::date,case when p_shop is null then 'personal' else 'shop' end)
    on conflict(token) do nothing;
  if not found then return false; end if;
  insert into public.growth_referral_visits_daily(referrer_id,day,source,visits)
    values(v_owner,(now() at time zone 'utc')::date,case when p_shop is null then 'personal' else 'shop' end,1)
    on conflict(referrer_id,day,source) do update set visits=public.growth_referral_visits_daily.visits+1;
  return true;
end $$;

create function public.growth_claim_referral_with_visit(p_code text, p_token uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v record;
begin
  if not public.growth_claim_referral(p_code) then return false; end if;
  delete from public.growth_referral_visit_tokens t using public.growth_referral_codes c
    where t.token=p_token and t.referrer_id=c.user_id and c.code=p_code and t.created_at>=now()-interval '24 hours'
    returning t.referrer_id,t.day,t.source into v;
  if found then
    update public.growth_referral_visits_daily set conversions=conversions+1
      where referrer_id=v.referrer_id and day=v.day and source=v.source and conversions<visits;
  end if;
  return true;
end $$;

create function public.growth_referral_summary(p_owner uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'visits',coalesce((select sum(visits) from public.growth_referral_visits_daily where referrer_id=p_owner),0),
    'shopVisits',coalesce((select sum(visits) from public.growth_referral_visits_daily where referrer_id=p_owner and source='shop'),0),
    'conversions',coalesce((select sum(conversions) from public.growth_referral_visits_daily where referrer_id=p_owner),0),
    'registrations',(select count(*) from public.growth_referrals where referrer_id=p_owner),
    'confirmed',(select count(*) from public.growth_referrals r join auth.users u on u.id=r.referred_id where r.referrer_id=p_owner and u.email_confirmed_at is not null),
    'shops',(select count(*) from public.shops s join public.growth_referrals r on r.referred_id=s.owner_id where r.referrer_id=p_owner),
    'publicShops',(select count(*) from public.shops s join public.growth_referrals r on r.referred_id=s.owner_id where r.referrer_id=p_owner and s.is_active and not coalesce(s.seller_onboarding_pending,false)),
    'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.day desc) from (
      select (r.created_at at time zone 'utc')::date as day, count(*) registrations,
        count(*) filter(where u.email_confirmed_at is not null) confirmed
      from public.growth_referrals r join auth.users u on u.id=r.referred_id where r.referrer_id=p_owner
      group by 1 order by 1 desc limit 90
    ) h),'[]'::jsonb)
  )
$$;
create function public.growth_my_referral_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  return public.growth_referral_summary(auth.uid());
end $$;
create function public.growth_referral_admin() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'total',jsonb_build_object(
      'visits',coalesce((select sum(visits) from public.growth_referral_visits_daily),0),
      'registrations',(select count(*) from public.growth_referrals),
      'confirmed',(select count(*) from public.growth_referrals r join auth.users u on u.id=r.referred_id where u.email_confirmed_at is not null),
      'shops',(select count(*) from public.shops s join public.growth_referrals r on r.referred_id=s.owner_id),
      'publicShops',(select count(*) from public.shops s join public.growth_referrals r on r.referred_id=s.owner_id where s.is_active and not coalesce(s.seller_onboarding_pending,false))),
    'sources',coalesce((select jsonb_agg(to_jsonb(x) order by (x.summary->>'visits')::bigint desc, (x.summary->>'registrations')::bigint desc) from (
      select c.code,c.enabled,public.growth_referral_summary(c.user_id) - 'history' summary,
        exists(select 1 from public.growth_referral_visit_buckets b where b.referrer_id=c.user_id and b.hits=121 and b.minute>now()-interval '1 day') capped,
        exists(select 1 from public.growth_referrals r where r.referrer_id=c.user_id and r.created_at>now()-interval '1 day'
          group by date_trunc('minute',r.created_at) having count(*)>=10) rapid
      from public.growth_referral_codes c order by
        (select coalesce(sum(v.visits),0) from public.growth_referral_visits_daily v where v.referrer_id=c.user_id) desc,
        (select count(*) from public.growth_referrals r where r.referrer_id=c.user_id) desc, c.created_at desc limit 100
    ) x),'[]'::jsonb)
  )
$$;
revoke all on function public.growth_record_referral_view(text,text,uuid,uuid), public.growth_claim_referral_with_visit(text,uuid), public.growth_referral_summary(uuid),
  public.growth_my_referral_summary(), public.growth_referral_admin() from public, anon, authenticated;
grant execute on function public.growth_record_referral_view(text,text,uuid,uuid), public.growth_referral_summary(uuid),
  public.growth_referral_admin() to service_role;
grant execute on function public.growth_my_referral_summary(), public.growth_claim_referral_with_visit(text,uuid) to authenticated;
commit;
