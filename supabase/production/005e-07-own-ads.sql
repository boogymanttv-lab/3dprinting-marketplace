-- Mission 005E: Production release SQL 07 of 09 (own ads). NOT APPLIED. Run only after the release approval.
-- Body = supabase/migrations/022_own_ads.sql verbatim, wrapped with the Production guards used by 004c-05..17.
-- Run: scripts/production-migrate.ps1 (sets printingbg.supabase_project_ref), one file at a time, in numeric order.
begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    or to_regclass('public.billing_sandbox') is not null then
    raise exception 'Expected the verified Production project';
  end if;
  -- no extra prerequisites
end $$;

-- Migration 022 (Mission 005D): first-party advertising managed by the administration.
-- Applied to the Sandbox project only; not applied to Production. Review before any Production run.
-- No third-party ad network, no HTML or scripts: a campaign is an image, a title and an https target.
-- Measurement is aggregate only (per campaign and day); no IP, user id or cookie is stored.

create table if not exists public.ad_campaigns (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) between 3 and 80),
  advertiser  text not null check (char_length(advertiser) between 2 and 80),
  shop_id     uuid references public.shops(id) on delete set null,
  slot        text not null check (slot in ('home_left', 'home_right')),
  image_url   text not null check (image_url ~ '^https://[^\s]+$' and char_length(image_url) <= 600),
  image_alt   text not null default '' check (char_length(image_alt) <= 140),
  target_url  text not null check (target_url ~ '^https://[^/@\s]+(/[^\s]*)?$' and char_length(target_url) <= 500),
  status      text not null default 'draft' check (status in ('draft', 'active', 'paused', 'ended')),
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists ad_campaigns_live_idx on public.ad_campaigns (slot, starts_at, ends_at) where status = 'active';

create table if not exists public.ad_daily_stats (
  campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  day         date not null,
  impressions integer not null default 0 check (impressions >= 0),
  clicks      integer not null default 0 check (clicks >= 0),
  primary key (campaign_id, day)
);

alter table public.ad_campaigns enable row level security;
alter table public.ad_daily_stats enable row level security;

-- Visitors may read only campaigns that are live right now; drafts, paused and ended ones stay private.
drop policy if exists "Live ad campaigns are public" on public.ad_campaigns;
create policy "Live ad campaigns are public" on public.ad_campaigns
  for select to anon, authenticated
  using (status = 'active' and now() >= starts_at and now() < ends_at);

revoke all on public.ad_campaigns, public.ad_daily_stats from anon, authenticated;
grant select on public.ad_campaigns to anon, authenticated;
-- The admin API and the counter route run with the service role; grant only what they need on these two new tables.
grant select, insert, update, delete on public.ad_campaigns to service_role;
grant select on public.ad_daily_stats to service_role;

-- One counter function. Only live campaigns are counted and a day can never show more clicks than impressions.
create or replace function public.record_ad_event(p_campaign uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_kind not in ('impression', 'click') then return; end if;
  if not exists (
    select 1 from public.ad_campaigns c
     where c.id = p_campaign and c.status = 'active' and now() >= c.starts_at and now() < c.ends_at
  ) then return; end if;

  insert into public.ad_daily_stats as s (campaign_id, day, impressions, clicks)
  values (p_campaign, (now() at time zone 'utc')::date, case when p_kind = 'impression' then 1 else 0 end, 0)
  on conflict (campaign_id, day) do update set
    impressions = s.impressions + case when p_kind = 'impression' then 1 else 0 end,
    clicks = case when p_kind = 'click' and s.clicks < s.impressions then s.clicks + 1 else s.clicks end;
end;
$$;

revoke all on function public.record_ad_event(uuid, text) from public, anon, authenticated;
grant execute on function public.record_ad_event(uuid, text) to service_role;

-- Ad images: a public bucket limited to small raster images (the upload route validates content as well).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ad-images', 'ad-images', true, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 1048576, allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];

do $$
begin
  if not (to_regclass('public.ad_campaigns') is not null and to_regclass('public.ad_daily_stats') is not null and (select relrowsecurity from pg_class where oid='public.ad_campaigns'::regclass) and (select relrowsecurity from pg_class where oid='public.ad_daily_stats'::regclass) and (select count(*) from public.ad_campaigns)=0 and not has_table_privilege('anon','public.ad_campaigns','INSERT') and not has_table_privilege('authenticated','public.ad_daily_stats','SELECT') and not has_function_privilege('authenticated','public.record_ad_event(uuid,text)','EXECUTE') and exists(select 1 from storage.buckets where id='ad-images' and public and file_size_limit=1048576)) then
    raise exception 'Post-check failed: ad tables with RLS, EMPTY (no active campaigns), counter private, bucket created';
  end if;
end $$;
notify pgrst,'reload schema';
commit;
