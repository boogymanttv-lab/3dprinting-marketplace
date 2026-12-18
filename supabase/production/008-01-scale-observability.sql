-- Additive, read-only operational metrics. Only the server service role may call this.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '90s';
do $$
begin
  if current_setting('printingbg.supabase_project_ref', true) is distinct from 'gyzjiwuaczfjrkztwjzm' then
    raise exception 'Unexpected project';
  end if;
end $$;

create index if not exists scale_listings_public_created_idx
  on public.listings (created_at desc, id) where is_active and not is_request_order;
create index if not exists scale_requests_status_created_idx
  on public.requests (status, created_at desc, id);
create index if not exists scale_shops_active_rating_idx
  on public.shops (rating desc, id) where is_active;

-- pg_trgm is already installed in public on Production. Fail closed if its location differs.
do $$ begin
  if not exists (select 1 from pg_extension e join pg_namespace n on n.oid=e.extnamespace
    where e.extname='pg_trgm' and n.nspname='public') then
    raise exception 'Expected pg_trgm in public';
  end if;
end $$;
create index if not exists scale_listings_title_trgm_idx on public.listings using gin (title public.gin_trgm_ops) where is_active;
create index if not exists scale_shops_name_trgm_idx on public.shops using gin (name public.gin_trgm_ops) where is_active;
create index if not exists scale_categories_name_trgm_idx on public.categories using gin (name public.gin_trgm_ops);

create or replace function public.scale_search_fuzzy(p_query text, p_limit integer default 8)
returns table(id text, label text, kind text, href text, detail text, score real)
language sql stable security definer set search_path = pg_catalog as $$
  with q as (select left(trim(p_query),120) as term), hits as (
    select l.id::text, l.title::text as title, 'listing'::text as kind, '/listings/'||l.id::text as href,
      l.material::text as detail, public.word_similarity(q.term,l.title) as score
    from public.listings l join public.shops s on s.id=l.shop_id cross join q
    where length(q.term)>=3 and l.is_active and s.is_active
      and (l.title operator(public.%) q.term or q.term operator(public.<%) l.title)
    union all
    select s.id::text,s.name::text,'store','/stores/'||s.slug,s.city,public.word_similarity(q.term,s.name)
    from public.shops s cross join q where length(q.term)>=3 and s.is_active
      and (s.name operator(public.%) q.term or q.term operator(public.<%) s.name)
    union all
    select c.id::text,c.name::text,'category','/category/'||c.slug,null::text,public.word_similarity(q.term,c.name)
    from public.categories c cross join q where length(q.term)>=3
      and (c.name operator(public.%) q.term or q.term operator(public.<%) c.name)
  )
  select id, title, kind, href, detail, score from hits where score >= 0.42
  order by score desc, title limit greatest(1,least(p_limit,40))
$$;
revoke all on function public.scale_search_fuzzy(text,integer) from public, anon, authenticated;
grant execute on function public.scale_search_fuzzy(text,integer) to service_role;

create or replace function public.scale_resource_summary()
returns jsonb language sql stable security definer set search_path = pg_catalog, public, storage as $$
  with refs(url) as (
    select jsonb_array_elements_text(case when jsonb_typeof(to_jsonb(l)->'images') = 'array'
      then to_jsonb(l)->'images' else '[]'::jsonb end) from public.listings l
    union all select logo_url from public.shops
    union all select banner_url from public.shops
    union all select image_url from public.requests
    union all select image_url from public.ad_campaigns
  ), objects as (
    select bucket_id, name, case when metadata->>'size' ~ '^[0-9]{1,15}$'
      then (metadata->>'size')::bigint else null end as bytes
    from storage.objects
  ), buckets as (
    select bucket_id, count(*) as files, sum(bytes) as bytes, count(*) filter (where bytes is null) as unknown_size
    from objects group by bucket_id
  )
  select jsonb_build_object(
    'database_bytes', pg_database_size(current_database()),
    'buckets', coalesce((select jsonb_agg(jsonb_build_object('bucket', bucket_id, 'files', files,
      'bytes', bytes, 'unknown_size', unknown_size) order by bucket_id) from buckets), '[]'::jsonb),
    'public_unlinked_candidates', (select count(*) from objects o
      where o.bucket_id in ('listing-images','shop-images','ad-images') and not exists (
        select 1 from refs r where r.url is not null and
          right(regexp_replace(r.url, '[?#].*$', ''), length(o.name)) = o.name
      ))
  )
$$;
revoke all on function public.scale_resource_summary() from public, anon, authenticated;
grant execute on function public.scale_resource_summary() to service_role;
commit;
