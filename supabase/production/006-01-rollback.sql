-- Rollback of 006-01 (Manufacturing Network). Removes ONLY what 006-01 added; requests, offers and orders (and their history) are untouched.
-- Offer/request rows keep their original columns; the extra 006 columns and the 006 tables are dropped (data in them is lost: take a backup first).
begin;
do $$
begin
  if current_setting('printingbg.supabase_project_ref', true) = 'gyzjiwuaczfjrkztwjzm'
     and coalesce(current_setting('printingbg.allow_production', true), '') <> 'yes' then
    raise exception 'Not approved for Production';
  end if;
end $$;
drop table if exists public.production_photos, public.custom_order_events, public.custom_orders, public.request_offer_comments, public.request_offer_revisions,
  public.request_matches, public.request_files, public.shop_capabilities cascade;
drop trigger if exists request_offer_revise on public.request_offers;
drop trigger if exists request_ops_init on public.requests;
drop policy if exists requests_visible on public.requests;
create policy "Requests are viewable by everyone" on public.requests for select using (true);
drop table if exists public.request_ops cascade;
drop function if exists public.request_ops_init(), public.request_offer_revise(), public.request_is_visible(uuid), public.shop_is_mine(uuid),
  public.request_file_register(uuid, uuid, text, text, text, integer, text), public.request_offer_submit(uuid, uuid, numeric, integer, jsonb, numeric, integer, text, integer),
  public.request_offer_comment_add(uuid, uuid, text), public.custom_order_open(uuid, uuid), public.custom_order_set_stage(uuid, uuid, text, text),
  public.production_photo_add(uuid, uuid, bigint, text, text, integer), public.manufacturing_tick(timestamptz);
alter table public.request_offers drop constraint if exists request_offers_total_check, drop constraint if exists request_offers_valid_check;
alter table public.request_offers drop column if exists quantity, drop column if exists unit_price, drop column if exists services, drop column if exists services_total,
  drop column if exists shipping_price, drop column if exists valid_until, drop column if exists revision, drop column if exists closed_reason, drop column if exists updated_at;
alter table public.requests drop column if exists kind, drop column if exists technology, drop column if exists material, drop column if exists color, drop column if exists quality,
  drop column if exists finishing, drop column if exists size_x_mm, drop column if exists size_y_mm, drop column if exists size_z_mm, drop column if exists delivery, drop column if exists needs_modeling;
-- accept_request_offer: remove the expiry line added by 006-01
do $$
declare def text; line text := 'if v_offer.valid_until is not null and v_offer.valid_until < now() then raise exception ''Офертата е изтекла''; end if;' || E'\n  ';
begin
  def := pg_get_functiondef('public.accept_request_offer(uuid)'::regprocedure);
  if position(line in def) > 0 then execute replace(def, line, ''); end if;
end $$;
do $$
declare c record; t text[];
begin
  if to_regclass('public.billing_cron_runs') is null then return; end if;
  select array_agg(m[1]) into t from (select regexp_matches(pg_get_constraintdef(oid), '''([a-z_-]+)''', 'g') m from pg_constraint where conrelid = 'public.billing_cron_runs'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%task%') x;
  if t is null or not ('manufacturing' = any (t)) then return; end if;
  for c in select conname from pg_constraint where conrelid = 'public.billing_cron_runs'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%task%' loop
    execute format('alter table public.billing_cron_runs drop constraint %I', c.conname);
  end loop;
  execute format('alter table public.billing_cron_runs add constraint billing_cron_runs_task_check check (task in (%s))', (select string_agg(quote_literal(x), ', ') from unnest(array_remove(t, 'manufacturing')) x));
end $$;
-- the two private storage buckets stay (Supabase forbids deleting them via SQL; remove with the Storage API after the files are gone)
notify pgrst, 'reload schema';
commit;
