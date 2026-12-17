-- Rollback of 005l-01 (advertising). Run only after the application code that uses it is no longer live (ads flag off). Seller campaigns and all new tables are ARCHIVED, not deleted.
-- Additive columns on ad_campaigns/shop tables stay (harmless, nullable); the checkout kind, apply_billing_event, task list and the public policy return to their previous definitions.
begin;
do $$
begin
  if current_setting('printingbg.supabase_project_ref', true) = 'gyzjiwuaczfjrkztwjzm'
     and coalesce(current_setting('printingbg.allow_production', true), '') <> 'yes' then raise exception 'Not approved for Production'; end if;
  if exists (select 1 from public.billing_checkouts where kind = 'ad_campaign' and state = 'pending') then raise exception 'Open ad checkouts exist: wait for them to expire or complete'; end if;
end $$;
-- restore the register's original subscription guard and drop the ad draft function (issued/draft ad documents are financial records and stay)
do $$
declare def text;
begin
  def := pg_get_functiondef('public.billing_issue_document(uuid,text,jsonb)'::regprocedure);
  if position('if d.source_ref ~ ''^in_'' and coalesce(' in def) > 0 then
    execute replace(def, 'if d.source_ref ~ ''^in_'' and coalesce(', 'if d.source_ref is not null and coalesce(');
  end if;
end $$;
drop function if exists public.billing_ad_draft(uuid);
do $$
declare sch text := 'rollback_archive_ads_' || to_char(now(), 'YYYYMMDDHH24MISS'); def text;
begin
  execute format('create schema %I', sch);
  execute format('create table %I.ad_campaigns_owned as select * from public.ad_campaigns where owner_id is not null', sch);
  execute format('create table %I.ad_campaign_events as select * from public.ad_campaign_events', sch);
  execute format('create table %I.ad_placements as select * from public.ad_placements', sch);
  execute format('create table %I.ad_settings as select * from public.ad_settings', sch);
  execute format('create table %I.ad_daily_stats_owned as select s.* from public.ad_daily_stats s join public.ad_campaigns c on c.id = s.campaign_id where c.owner_id is not null', sch);
  execute format('revoke all on schema %I from public, anon, authenticated', sch);
  -- paid seller campaigns reference billing_checkouts and stay as the financial record in the archive; they leave the live table
  delete from public.ad_campaigns where owner_id is not null;
  def := pg_get_functiondef('public.apply_billing_event(text,text,text,bigint,uuid,jsonb)'::regprocedure);
  def := replace(def, 'if b.kind=''ad_campaign'' then perform public.ad_campaign_mark_paid(b.id, p_data->>''intent'', p_data->>''charge''); elsif b.kind=''credits_topup'' then', 'if b.kind=''credits_topup'' then');
  execute def;
end $$;
drop function if exists public.ad_campaign_mark_paid(uuid, text, text, timestamptz), public.ad_campaign_checkout_prepare(uuid, uuid, timestamptz),
  public.ad_campaign_admin_action(uuid, uuid, text, text, timestamptz), public.ad_campaign_review(uuid, uuid, text, text, timestamptz), public.ad_campaign_cancel(uuid, uuid, timestamptz),
  public.ad_campaign_submit(uuid, uuid, timestamptz), public.ad_campaign_create(uuid, uuid, text, text, uuid, text, text, text, text, timestamptz, integer, timestamptz),
  public.ad_tick(timestamptz), public.record_ad_event_v2(uuid, text, text, timestamptz), public.ad_availability(text, timestamptz, integer, timestamptz),
  public.ad_max_concurrent(text, timestamptz, timestamptz, uuid, timestamptz), public.ad_log(uuid, uuid, text, text);
alter table public.ad_campaigns drop constraint if exists ad_campaigns_owner_paid, drop constraint if exists ad_campaigns_amount_check, drop constraint if exists ad_campaigns_kind_fields, drop constraint if exists ad_campaigns_kind_check, drop constraint if exists ad_campaigns_slot_fk, drop constraint if exists ad_campaigns_status_check;
alter table public.ad_campaigns add constraint ad_campaigns_status_check check (status in ('draft', 'active', 'paused', 'ended'));
alter table public.ad_campaigns add constraint ad_campaigns_slot_check check (slot in ('home_left', 'home_right'));
drop table if exists public.ad_event_dedupe, public.ad_campaign_events, public.ad_settings, public.ad_placements;
drop policy if exists "Live ad campaigns are public" on public.ad_campaigns;
create policy "Live ad campaigns are public" on public.ad_campaigns for select to anon, authenticated using (status = 'active' and now() >= starts_at and now() < ends_at);
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'public.billing_checkouts'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%ad_campaign%' loop
    execute format('alter table public.billing_checkouts drop constraint %I', c.conname);
  end loop;
  alter table public.billing_checkouts add constraint billing_checkouts_kind_check check (kind in ('order_payment', 'subscription', 'credits_topup'));
  for c in select conname from pg_constraint where conrelid = 'public.billing_cron_runs'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%task%' loop
    execute format('alter table public.billing_cron_runs drop constraint %I', c.conname);
  end loop;
  alter table public.billing_cron_runs add constraint billing_cron_runs_task_check check (task in
    ('reconcile', 'recover', 'limits', 'notify', 'paid-email', 'health', 'webhook', 'legal-mail', 'order-complaints', 'seller-verification', 'email-queue'));
end $$;
notify pgrst, 'reload schema';
commit;
