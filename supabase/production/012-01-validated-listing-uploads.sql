-- Requires explicit Production approval. Apply before deploying the upload writer.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('listing-image-quarantine','listing-image-quarantine',false,50000000,array['image/jpeg','image/png','image/webp']);

-- No client read/write access. Signed upload tokens are issued only by the server.
create policy "Private listing quarantine" on storage.objects as restrictive
for all to anon, authenticated using (bucket_id <> 'listing-image-quarantine')
with check (bucket_id <> 'listing-image-quarantine');

-- New listing originals can only be written by the validation service.
create policy "Validated listing inserts only" on storage.objects as restrictive
for insert to anon, authenticated
with check (bucket_id <> 'listing-images' or (storage.foldername(name))[1] is distinct from 'listings');
create policy "Validated listing changes only" on storage.objects as restrictive
for update to anon, authenticated
using (bucket_id <> 'listing-images' or (storage.foldername(name))[1] is distinct from 'listings')
with check (bucket_id <> 'listing-images' or (storage.foldername(name))[1] is distinct from 'listings');
create policy "Keep listing originals" on storage.objects as restrictive
for delete to anon, authenticated
using (bucket_id <> 'listing-images' or (storage.foldername(name))[1] is distinct from 'listings');

create table public.listing_image_uploads (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  shop_id uuid not null,
  mime text not null check (mime in ('image/jpeg','image/png','image/webp')),
  expected_bytes bigint not null check (expected_bytes between 1 and 50000000),
  state text not null default 'pending' check (state in ('pending','ready','abandoned')),
  public_url text unique,
  sha256 text,
  created_at timestamptz not null default now(),
  check (state <> 'ready' or (public_url is not null and sha256 ~ '^[0-9a-f]{64}$'))
);
create index on public.listing_image_uploads(owner_id,created_at);
alter table public.listing_image_uploads enable row level security;
revoke all on public.listing_image_uploads from public, anon, authenticated;
grant select,insert,update,delete on public.listing_image_uploads to service_role;

-- Lock the registry row against concurrent cleanup.
create function public.lock_validated_listing_image(p_shop uuid,p_url text) returns boolean
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  perform id from public.listing_image_uploads
    where public_url=p_url and shop_id=p_shop and state='ready' for update;
  return found;
end $$;
revoke all on function public.lock_validated_listing_image(uuid,text) from public,anon;
grant execute on function public.lock_validated_listing_image(uuid,text) to authenticated,service_role;

-- The existing postgres-owned offer-acceptance RPC copies the request image.
-- Only that privileged execution context may retain the matching request image.
create function public.check_validated_listing_images() returns trigger
language plpgsql security invoker set search_path = pg_catalog, public, pg_temp as $$
declare u text; old_images jsonb := '[]'::jsonb;
begin
  if tg_op = 'UPDATE' then
    old_images := coalesce(to_jsonb(old)->'images','[]'::jsonb);
    if new.shop_id is distinct from old.shop_id then old_images := '[]'::jsonb; end if;
  end if;
  for u in select jsonb_array_elements_text(coalesce(nullif(to_jsonb(new)->'images','null'::jsonb),'[]'::jsonb))
  loop
    if old_images ? u then continue; end if;
    if tg_op = 'INSERT' and current_user = 'postgres' and new.is_request_order and exists (
      select 1 from public.request_offers o join public.requests r on r.id=o.request_id
      where o.shop_id=new.shop_id and r.image_url=u and r.buyer_id=auth.uid()
        and r.status='open' and o.status='pending'
    ) then continue; end if;
    if not public.lock_validated_listing_image(new.shop_id,u) then
      raise exception 'Image must be validated for this shop' using errcode='23514';
    end if;
  end loop;
  return new;
end $$;
revoke all on function public.check_validated_listing_images() from public,anon,authenticated;
create trigger check_validated_listing_images before insert or update of images,shop_id on public.listings
for each row execute function public.check_validated_listing_images();


-- A cleanup claim prevents future publication before any Storage deletion.
create function public.abandon_listing_image_upload(p_id uuid,p_owner uuid) returns boolean
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare r public.listing_image_uploads%rowtype;
begin
  select * into r from public.listing_image_uploads where id=p_id and owner_id=p_owner for update;
  if not found then return false; end if;
  if r.public_url is not null and exists (
    select 1 from public.listings l where coalesce(to_jsonb(l)->'images','[]'::jsonb) ? r.public_url
  ) then return false; end if;
  update public.listing_image_uploads set state='abandoned' where id=p_id;
  return true;
end $$;
revoke all on function public.abandon_listing_image_upload(uuid,uuid) from public,anon,authenticated;
grant execute on function public.abandon_listing_image_upload(uuid,uuid) to service_role;

create function public.stale_listing_image_uploads(p_owner uuid)
returns table(id uuid,shop_id uuid,mime text)
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select u.id,u.shop_id,u.mime from public.listing_image_uploads u
  where u.owner_id=p_owner and u.created_at < now() - interval '24 hours'
    and (u.public_url is null or not exists (
      select 1 from public.listings l where coalesce(to_jsonb(l)->'images','[]'::jsonb) ? u.public_url
    ))
  order by u.created_at limit 20
$$;
revoke all on function public.stale_listing_image_uploads(uuid) from public,anon,authenticated;
grant execute on function public.stale_listing_image_uploads(uuid) to service_role;

commit;
