import { Suspense } from 'react'
import Link from 'next/link'
import { unstable_cache } from 'next/cache'
import { LISTINGS_TAG, SHOPS_TAG } from '@/lib/cache-sync'
import { notFound, redirect } from 'next/navigation'
import type { Metadata } from 'next'
import { ArrowRight, PencilRuler, X } from 'lucide-react'
import { createAdminClient } from '@/lib/supabase/admin'
import { categoryScope } from '@/lib/seo'
import {
  CATALOG_CONDITIONS, CATALOG_PAGE_SIZE, catalogUrl, isFilteredCatalog, parseCatalogParams,
  type CatalogCondition, type CatalogFilters, type RawParams,
} from '@/lib/catalog'
import { BULGARIAN_CITIES } from '@/lib/cities'
import { MATERIAL_LABELS, type Category, type Listing, type MaterialType } from '@/types'
import { ListingCard } from '@/components/listings/ListingCard'
import { CatalogListImpression, SearchImpression } from '@/components/analytics/CatalogAnalytics'
import { PromotedListings } from '@/components/ads/Promoted'
import { AdSlot } from '@/components/ads/AdSlot'
import { getBanner, getPromotedListings } from '@/lib/ads-public'
import { CatalogFilterForm, type CatalogFacets } from '@/components/catalog/CatalogFilters'
import { MobileFilters } from '@/components/catalog/MobileFilters'
import { SortSelect } from '@/components/catalog/SortSelect'
import { SearchBar } from '@/components/search/SearchBar'
import { SaveSearch } from '@/components/growth/GrowthActions'
import { Container } from '@/components/ui/Layout'
import { ButtonLink } from '@/components/ui/Button'
import { CardSkeleton, EmptyState } from '@/components/ui/States'

export const revalidate = 60

const TITLE = 'Каталог 3D изделия, принтери и материали'
const DESCRIPTION = 'Всички обяви в 3DPrintingBG: 3D принтирани изделия, принтери, филамент, смола и части от магазини в България. Търси, филтрирай по цена, материал и град.'

export async function generateMetadata({ searchParams }: { searchParams: Promise<RawParams> }): Promise<Metadata> {
  const raw = await searchParams
  const filters = parseCatalogParams(raw)
  const page = typeof raw.page === 'string' && /^[1-9]\d*$/.test(raw.page) ? Number(raw.page) : 1
  const filtered = !filters || isFilteredCatalog(filters)
  return {
    title: page > 1 && !filtered ? `${TITLE} — страница ${page}` : TITLE,
    description: DESCRIPTION,
    // Filtered and searched views are useful to people but are not separate pages for search engines.
    alternates: { canonical: filtered ? '/listings' : catalogUrl({}, page) },
    robots: filtered ? { index: false, follow: true } : undefined,
  }
}

const getCategories = unstable_cache(async () => {
  const { data, error } = await createAdminClient().from('categories').select('*').order('sort_order')
  if (error) throw new Error('Unable to load public categories', { cause: error })
  return (data ?? []) as Category[]
}, ['catalog-categories'], { revalidate: 300 })

/** Values that actually occur in the live catalog; the filter panel offers nothing else. */
const getFacets = unstable_cache(async (): Promise<CatalogFacets> => {
  const { data, error } = await createAdminClient().from('listings')
    .select('material, city, condition, price, shop:shops!inner(is_active)')
    .eq('is_active', true).eq('shop.is_active', true).eq('is_request_order', false)
    .limit(5000)
  if (error) throw new Error('Unable to load catalog facets', { cause: error })
  const rows = data ?? []
  const materials = (Object.keys(MATERIAL_LABELS) as MaterialType[]).filter(material => rows.some(row => row.material === material))
  const cityValues = rows.map(row => row.city?.toLowerCase()).filter((city): city is string => Boolean(city))
  const cities = BULGARIAN_CITIES.filter(city => cityValues.some(value => value.includes(city.name.toLowerCase())))
  const conditions = (Object.keys(CATALOG_CONDITIONS) as CatalogCondition[]).filter(condition => rows.some(row => row.condition === condition))
  const maxPrice = rows.length ? Math.max(...rows.map(row => Number(row.price) || 0)) : null
  return { materials, cities, conditions, maxPrice }
}, ['catalog-facets'], { revalidate: 300, tags: [LISTINGS_TAG, SHOPS_TAG] })

function catalogQuery(filters: CatalogFilters, categoryIds: string[], cityName: string | null, head = false) {
  let query = createAdminClient().from('listings')
    .select('id,shop_id,category_id,title,description,price,currency,quantity,condition,material,images,tags,city,is_active,is_featured,is_request_order,promo_rank,promo_until,view_count,created_at,updated_at,shop:shops!inner(id,name,city,rating,is_active,created_at,verified_at,top_at,stripe_connect_charges_enabled),category:categories(id,name,slug)', { count: 'exact', head })
    .eq('is_active', true).eq('shop.is_active', true).eq('is_request_order', false)
  if (filters.q) query = query.textSearch('title', filters.q, { type: 'websearch' })
  if (categoryIds.length) query = query.in('category_id', categoryIds)
  if (filters.material) query = query.eq('material', filters.material)
  if (cityName) query = query.ilike('city', `%${cityName}%`)
  if (filters.condition) query = query.eq('condition', filters.condition)
  if (filters.min !== undefined) query = query.gte('price', filters.min)
  if (filters.max !== undefined) query = query.lte('price', filters.max)
  return query
}

// Checked before streaming starts, so a page past the end answers with a real 404 status.
const loadCount = async (filters: CatalogFilters, categoryIds: string[], cityName: string | null) => {
  const { count, error } = await catalogQuery(filters, categoryIds, cityName, true)
  if (error) throw new Error('Unable to count the public catalog', { cause: error })
  return count ?? 0
}
const getCount = unstable_cache(loadCount, ['catalog-count'], { revalidate: 60, tags: [LISTINGS_TAG, SHOPS_TAG] })

const loadResults = async (filters: CatalogFilters, categoryIds: string[], cityName: string | null, page: number) => {
  const base = () => catalogQuery(filters, categoryIds, cityName)

  const from = (page - 1) * CATALOG_PAGE_SIZE
  let query = base()
  switch (filters.sort) {
    case 'newest': query = query.order('created_at', { ascending: false }); break
    case 'price-asc': query = query.order('price', { ascending: true }); break
    case 'price-desc': query = query.order('price', { ascending: false }); break
    case 'popular': query = query.order('view_count', { ascending: false }); break
    default: query = query.order('promo_rank', { ascending: false }).order('created_at', { ascending: false })
  }
  const { data, count, error } = await query.order('id').range(from, from + CATALOG_PAGE_SIZE - 1)
  if (error?.code === 'PGRST103') return null
  if (error) throw new Error('Unable to load the public catalog', { cause: error })
  return { listings: (data ?? []) as unknown as Listing[], count: count ?? 0 }
}
const getResults = unstable_cache(loadResults, ['catalog-results'], { revalidate: 60, tags: [LISTINGS_TAG, SHOPS_TAG] })

export default async function CatalogPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  const raw = await searchParams
  const filters = parseCatalogParams(raw)
  const pageValue = raw.page
  if (!filters || (pageValue !== undefined && (typeof pageValue !== 'string' || !/^[1-9]\d{0,5}$/.test(pageValue)))) notFound()
  const page = pageValue ? Number(pageValue) : 1

  const [categories, facets] = await Promise.all([getCategories(), getFacets()])
  const parents = categories.filter(category => !category.parent_id)
  const subcategories = categories.filter(category => category.parent_id)

  // Category / subcategory: unknown values are a 404; a subcategory left over from another
  // category (the filter form keeps it) is dropped rather than failing.
  let parent = parents.find(category => category.slug === filters.category)
  if (filters.category && !parent) notFound()
  const sub = filters.sub ? subcategories.find(category => category.slug === filters.sub) : undefined
  if (filters.sub && !sub) notFound()
  if (sub && !parent) parent = parents.find(category => category.id === sub.parent_id)
  if (sub && parent && sub.parent_id !== parent.id) redirect(catalogUrl({ ...filters, sub: undefined }))
  const scope = parent ? categoryScope(categories, parent, sub?.slug) ?? [] : []

  const city = filters.city ? BULGARIAN_CITIES.find(entry => entry.slug === filters.city) : undefined
  if (filters.city && !city) notFound()

  const normalized: CatalogFilters = { ...filters, category: parent?.slug }
  // A plain GET form also sends empty fields (min=&city=); answer with the clean address instead.
  const blank = ['q', 'category', 'sub', 'material', 'city', 'condition', 'min', 'max', 'sort'].some(key => raw[key] === '')
  if (blank) redirect(catalogUrl(normalized, page))
  const categoryIds = scope.map(category => category.id)
  if (page > 1 && (page - 1) * CATALOG_PAGE_SIZE >= await (normalized.q ? loadCount : getCount)(normalized, categoryIds, city?.name ?? null)) notFound()
  const url = catalogUrl(normalized, page)
  const filtered = isFilteredCatalog(normalized)
  const activeCount = [normalized.category, normalized.material, normalized.city, normalized.condition,
    normalized.min !== undefined || normalized.max !== undefined ? 'price' : undefined].filter(Boolean).length

  const title = filters.q
    ? `Резултати за „${filters.q}“`
    : parent ? [parent.name, sub?.name].filter(Boolean).join(' · ') : 'Каталог'

  const chips: { label: string; href: string }[] = [
    ...(parent ? [{ label: parent.name, href: catalogUrl({ ...normalized, category: undefined, sub: undefined }) }] : []),
    ...(sub ? [{ label: sub.name, href: catalogUrl({ ...normalized, sub: undefined }) }] : []),
    ...(normalized.material ? [{ label: MATERIAL_LABELS[normalized.material as MaterialType], href: catalogUrl({ ...normalized, material: undefined }) }] : []),
    ...(city ? [{ label: city.name, href: catalogUrl({ ...normalized, city: undefined }) }] : []),
    ...(normalized.condition ? [{ label: CATALOG_CONDITIONS[normalized.condition], href: catalogUrl({ ...normalized, condition: undefined }) }] : []),
    ...(normalized.min !== undefined || normalized.max !== undefined ? [{
      label: `${normalized.min ?? 0} – ${normalized.max ?? '∞'} €`,
      href: catalogUrl({ ...normalized, min: undefined, max: undefined }),
    }] : []),
  ]

  const filterForm = (prefix: string) => (
    <CatalogFilterForm idPrefix={prefix} filters={normalized} facets={facets} categories={parents} subcategories={subcategories} />
  )

  return (
    <div className="catalog-page pt-6 pb-12 md:pt-8 md:pb-16">
      <Container>
        <nav aria-label="Навигация" className="mb-5 text-sm text-muted">
          <ol className="flex flex-wrap items-center gap-1.5">
            <li><Link href="/" className="hover:text-ink">Начало</Link></li>
            <li aria-hidden="true">/</li>
            <li>{filtered ? <Link href="/listings" className="hover:text-ink">Каталог</Link> : <span aria-current="page" className="text-ink">Каталог</span>}</li>
            {filtered && <><li aria-hidden="true">/</li><li aria-current="page" className="text-ink">{title === 'Каталог' ? 'Филтрирани резултати' : title}</li></>}
          </ol>
        </nav>

        <header className="catalog-heading mb-6 flex flex-col gap-4 border-b border-line pb-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <p className="eyebrow mb-2">Маркетплейс</p>
            <h1 className="text-3xl leading-tight font-semibold text-ink md:text-4xl">{title}</h1>
            <p className="mt-2 text-muted">
              Готови 3D принтирани изделия, принтери, материали и части от магазините в платформата.
              Не намираш нужното? <Link href="/requests/new" className="font-medium text-gold underline-offset-4 hover:underline">Заяви изработка</Link>.
            </p>
          </div>
          <div className="w-full lg:max-w-md"><SearchBar defaultValue={filters.q} /></div>
        </header>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[260px_1fr] lg:gap-10">
          <aside className="hidden lg:block" aria-label="Филтри">
            <div className="catalog-filter-panel sticky top-[calc(var(--header-h)+24px)] rounded-lg border border-line bg-white p-5">
              <h2 className="mb-4 text-base font-semibold text-ink">Филтри</h2>
              {filterForm('desktop')}
            </div>
          </aside>

          <div className="min-w-0">
            <Suspense key={url} fallback={<ResultsSkeleton />}>
              <Results filters={normalized} categoryIds={categoryIds} cityName={city?.name ?? null}
                page={page} chips={chips} activeCount={activeCount} mobileFilters={filterForm('mobile')} />
            </Suspense>
          </div>
        </div>
      </Container>
    </div>
  )
}

function ResultsSkeleton() {
  return (
    <div>
      <div className="mb-6 h-10" />
      <div role="status" aria-label="Зареждане на резултатите" className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => <CardSkeleton key={index} />)}
      </div>
    </div>
  )
}

async function Results({ filters, categoryIds, cityName, page, chips, activeCount, mobileFilters }: {
  filters: CatalogFilters; categoryIds: string[]; cityName: string | null; page: number
  chips: { label: string; href: string }[]; activeCount: number; mobileFilters: React.ReactNode
}) {
  // 005J: paid placements (page 1 only). Both are empty until a paid, approved campaign is live.
  const [promoted, banner] = page === 1 ? await Promise.all([getPromotedListings('catalog_listings', 4), getBanner('catalog_banner')]) : [[], null]
  // User-entered search text never becomes a shared cache key.
  const result = await (filters.q ? loadResults : getResults)(filters, categoryIds, cityName, page)
  if (!result || (page > 1 && (page - 1) * CATALOG_PAGE_SIZE >= result.count)) notFound()
  const { listings, count } = result
  const totalPages = Math.max(1, Math.ceil(count / CATALOG_PAGE_SIZE))
  const list = filters.q ? 'search_results' : 'marketplace'
  const first = (page - 1) * CATALOG_PAGE_SIZE + 1
  const last = Math.min(count, page * CATALOG_PAGE_SIZE)
  const pager = 'inline-flex h-10 items-center rounded-lg border border-line-strong bg-white px-4 text-sm font-medium text-ink transition-colors hover:border-ink'

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted" aria-live="polite">
          {count === 0 ? 'Няма резултати' : <>
            <strong className="font-semibold text-ink">{count}</strong> {count === 1 ? 'резултат' : 'резултата'}
            {totalPages > 1 && <> · показани {first}–{last}</>}
          </>}
        </p>
        <div className="flex items-center gap-2">
          <MobileFilters activeCount={activeCount}>{mobileFilters}</MobileFilters>
          <SortSelect filters={filters} />
        </div>
      </div>

      {chips.length > 0 && (
        <ul className="mb-6 flex flex-wrap gap-2" aria-label="Активни филтри">
          {chips.map(chip => (
            <li key={chip.label}>
              <Link href={chip.href} aria-label={`Премахни филтъра ${chip.label}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line-strong bg-white pr-2.5 pl-3 text-[13px] font-medium text-ink transition-colors hover:border-ink">
                {chip.label}<X size={13} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {banner && <div className="mb-6"><AdSlot ad={banner} wide /></div>}
      <PromotedListings items={promoted} />

      {filters.q && page === 1 && <><SearchImpression area="listings" count={count} /><div className="mb-5"><SaveSearch query={filters.q} category={filters.category ?? ''} /></div></>}

      {listings.length > 0 ? (
        <>
          <CatalogListImpression list={list} ids={listings.map(listing => listing.id)} />
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4">
            {listings.map((listing, index) => (
              <li key={listing.id}><ListingCard headingLevel="h2" listing={listing} list={list} index={index} /></li>
            ))}
          </ul>
          {totalPages > 1 && (
            <nav aria-label="Страници" className="mt-10 flex items-center justify-center gap-3">
              {page > 1 && <Link href={catalogUrl(filters, page - 1)} className={pager} rel="prev">← Назад</Link>}
              <span className="px-2 text-sm text-muted">Страница {page} от {totalPages}</span>
              {page < totalPages && <Link href={catalogUrl(filters, page + 1)} className={pager} rel="next">Напред →</Link>}
            </nav>
          )}
        </>
      ) : (
        <EmptyState
          icon={<PencilRuler size={20} aria-hidden="true" />}
          title="Няма изделия с тези филтри"
          description="Премахни някой филтър или опиши какво търсиш в заявка: производителите ще ти изпратят оферти."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <ButtonLink href="/listings" variant="secondary">Изчисти филтрите</ButtonLink>
              <ButtonLink href="/requests/new" variant="accent" trailing={<ArrowRight size={16} aria-hidden="true" />}>Заяви изработка</ButtonLink>
            </div>
          }
        />
      )}
    </>
  )
}
