-- Apply only after 004b.sql on the confirmed 3DPrintingBG Staging project.
begin;
do $$
begin
  if not exists (
    select from public.billing_sandbox
    where singleton and supabase_project_ref = 'hyhystfcjefqafteuhlo'
  ) then raise exception 'Unexpected Staging marker'; end if;
end $$;

drop policy if exists staging_public_category_read on public.categories;
create policy staging_public_category_read on public.categories
  for select to anon,authenticated using (true);
drop policy if exists staging_public_plan_read on public.plans;
create policy staging_public_plan_read on public.plans
  for select to anon,authenticated using (true);

grant usage on schema public to anon,authenticated,service_role;
revoke all on all tables in schema public from public,anon,authenticated;
revoke all on all tables in schema public from service_role;
grant select on all tables in schema public to service_role;
grant insert,update,delete on public.profiles,public.shops,public.listings,public.orders,
  public.order_items,public.blog_posts,public.promo_links,public.promo_claims,public.services,
  public.service_orders to service_role;
grant update on public.plans to service_role;
grant select on public.categories,public.shops,public.listings,public.reviews,public.requests,public.plans,public.blog_posts to anon;
do $$
declare p record;
begin
 for p in select distinct tablename,cmd from pg_policies
 where schemaname='public' and roles && array['public','authenticated']::name[]
 loop
   -- SELECT is also required for UPDATE/DELETE under PostgREST and RLS.
   if p.cmd='ALL' then execute format('grant select,insert,update,delete on public.%I to authenticated',p.tablename);
   else execute format('grant %s on public.%I to authenticated',p.cmd,p.tablename);
   end if;
 end loop;
end $$;
revoke insert on public.orders,public.order_items from authenticated;
revoke insert,update,delete on public.plans from authenticated;
revoke all on public.billing_sandbox,public.billing_checkouts,public.billing_events,public.billing_objects from public,anon,authenticated,service_role;
grant select on public.billing_sandbox to service_role;
grant select,insert,update on public.billing_checkouts,public.billing_events,public.billing_objects to service_role;
revoke all on function public.accept_request_offer(uuid) from public,anon;
grant execute on function public.accept_request_offer(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
