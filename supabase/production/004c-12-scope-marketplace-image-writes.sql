-- Prepared follow-up only; requires separate Production approval.
begin;
set local lock_timeout='5s';
set local statement_timeout='2min';
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from 'gyzjiwuaczfjrkztwjzm'
    or to_regclass('public.billing_sandbox') is not null then
    raise exception 'Expected verified Production';
  end if;
end $$;

create function public.owns_marketplace_image_path(object_name text) returns boolean
language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
  with path as (select storage.foldername(object_name) as parts, auth.uid() as actor)
  select coalesce((actor is not null and (
    (cardinality(parts)=1 and parts[1]=actor::text)
    or (cardinality(parts)=2 and parts[1]='requests' and parts[2]=actor::text)
    or (cardinality(parts)=2 and parts[1]='listings' and exists (
      select 1 from public.shops s where s.id::text=parts[2] and s.owner_id=actor
    ))
  )),false) from path
$$;
revoke execute on function public.owns_marketplace_image_path(text) from public,anon;
grant execute on function public.owns_marketplace_image_path(text) to authenticated;

alter policy "Authenticated users can upload listing images" on storage.objects
  to authenticated with check (bucket_id='listing-images' and public.owns_marketplace_image_path(name));
alter policy "Users can delete own listing images" on storage.objects
  to authenticated using (bucket_id='listing-images' and public.owns_marketplace_image_path(name));

create policy "Shop owners can replace own images" on storage.objects for update to authenticated
  using (bucket_id='shop-images' and auth.uid()::text=(storage.foldername(name))[1])
  with check (bucket_id='shop-images' and auth.uid()::text=(storage.foldername(name))[1]);
commit;
