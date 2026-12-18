-- Additive growth features. No existing business records are rewritten.
begin;
create table public.growth_referral_codes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code text not null unique default replace(gen_random_uuid()::text, '-', ''),
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.growth_referrals (
  referred_id uuid primary key references auth.users(id) on delete cascade,
  referrer_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (referred_id <> referrer_id)
);
create index growth_referrals_referrer_idx on public.growth_referrals(referrer_id);
create table public.shop_follows (
  user_id uuid not null references auth.users(id) on delete cascade,
  shop_id uuid not null references public.shops(id) on delete cascade,
  notifications_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  primary key(user_id, shop_id)
);
create table public.saved_searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  query text not null check (char_length(btrim(query)) between 2 and 100),
  category text not null default '' check (category ~ '^[a-z0-9-]{0,80}$'),
  notifications_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  unique(user_id, query, category)
);
alter table public.growth_referral_codes enable row level security;
alter table public.growth_referrals enable row level security;
alter table public.shop_follows enable row level security;
alter table public.saved_searches enable row level security;
revoke all on public.growth_referral_codes, public.growth_referrals, public.shop_follows, public.saved_searches from public, anon, authenticated;
grant all on public.growth_referral_codes, public.growth_referrals, public.shop_follows, public.saved_searches to service_role;
grant select, delete on public.shop_follows, public.saved_searches to authenticated;
grant insert(user_id,shop_id,notifications_enabled), update(notifications_enabled) on public.shop_follows to authenticated;
grant insert(user_id,query,category,notifications_enabled), update(notifications_enabled) on public.saved_searches to authenticated;
create policy own_follows on public.shop_follows for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_searches on public.saved_searches for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create function public.growth_my_referral() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); c text; enabled_flag boolean;
begin
  if uid is null then raise insufficient_privilege; end if;
  insert into public.growth_referral_codes(user_id) values(uid) on conflict(user_id) do nothing;
  select code, enabled into c, enabled_flag from public.growth_referral_codes where user_id=uid;
  return jsonb_build_object('code', case when enabled_flag then c else null end,
    'registrations', (select count(*) from public.growth_referrals where referrer_id=uid));
end $$;
create function public.growth_claim_referral(p_code text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); owner_id uuid;
begin
  if uid is null or p_code is null or p_code !~ '^[a-f0-9]{32}$' then return false; end if;
  if not exists (select 1 from auth.users where id=uid and created_at > now()-interval '24 hours' and email_confirmed_at is not null) then return false; end if;
  select user_id into owner_id from public.growth_referral_codes where code=p_code and enabled;
  if owner_id is null or owner_id=uid then return false; end if;
  insert into public.growth_referrals(referred_id,referrer_id) values(uid,owner_id) on conflict(referred_id) do nothing;
  return found;
end $$;
create function public.growth_new_listings() returns table(id uuid, title text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.id, l.title, l.created_at from public.listings l join public.shops s on s.id=l.shop_id
  where auth.uid() is not null and l.is_active and s.is_active and not coalesce(l.is_request_order,false)
    and l.created_at > now()-interval '30 days'
    and (exists(select 1 from public.shop_follows f where f.user_id=auth.uid() and f.shop_id=l.shop_id
      and f.notifications_enabled and l.created_at>f.created_at)
    or exists(select 1 from public.saved_searches q where q.user_id=auth.uid() and q.notifications_enabled
      and l.created_at>q.created_at and strpos(lower(l.title),lower(q.query))>0
      and (q.category='' or exists(select 1 from public.categories c where c.id=l.category_id and c.slug=q.category))))
  order by l.created_at desc limit 50
$$;
revoke all on function public.growth_my_referral(), public.growth_claim_referral(text), public.growth_new_listings() from public, anon;
grant execute on function public.growth_my_referral(), public.growth_claim_referral(text), public.growth_new_listings() to authenticated;

create function public.growth_guard_preferences() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 7421));
  if tg_table_name='shop_follows' then
    if not exists(select 1 from public.shops where id=new.shop_id and is_active) then raise invalid_parameter_value; end if;
    if (select count(*) from public.shop_follows where user_id=new.user_id)>=100 then raise exception 'follow limit'; end if;
  else
    if new.category<>'' and not exists(select 1 from public.categories where slug=new.category) then raise invalid_parameter_value; end if;
    if (select count(*) from public.saved_searches where user_id=new.user_id)>=50 then raise exception 'search limit'; end if;
  end if;
  return new;
end $$;
create trigger growth_follow_guard before insert on public.shop_follows for each row execute function public.growth_guard_preferences();
create trigger growth_search_guard before insert on public.saved_searches for each row execute function public.growth_guard_preferences();
revoke all on function public.growth_guard_preferences() from public, anon, authenticated;

create function public.growth_recommendations() returns table(id uuid,title text,created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.id,l.title,l.created_at from public.listings l join public.shops s on s.id=l.shop_id
  where auth.uid() is not null and l.is_active and s.is_active and not coalesce(l.is_request_order,false)
    and (exists(select 1 from public.shop_follows f where f.user_id=auth.uid() and f.shop_id=l.shop_id)
    or exists(select 1 from public.saved_searches q where q.user_id=auth.uid() and strpos(lower(l.title),lower(q.query))>0
      and (q.category='' or exists(select 1 from public.categories c where c.id=l.category_id and c.slug=q.category))))
  order by l.created_at desc limit 12
$$;
revoke all on function public.growth_recommendations() from public, anon;
grant execute on function public.growth_recommendations() to authenticated;

commit;
