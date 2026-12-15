import { Suspense } from 'react'
import { unstable_cache } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { ListingCard } from '@/components/listings/ListingCard'
import { CategoryBar } from '@/components/listings/CategoryBar'
import { RecentlyViewedSection } from '@/components/listings/RecentlyViewedSection'
import { SearchBar } from '@/components/search/SearchBar'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { catalogHref, catalogPage, categoryScope } from '@/lib/seo'
import Image from 'next/image'
import { ArrowRight, CheckCircle2, MapPin, PencilRuler, Star } from 'lucide-react'
import type { Listing, Shop, Category } from '@/types'
import type { Metadata } from 'next'
import { CatalogListImpression, SearchImpression } from '@/components/analytics/CatalogAnalytics'
import { BULGARIAN_CITIES } from '@/lib/cities'
import { cn } from '@/lib/utils'
import { Container, SectionHeader } from '@/components/ui/Layout'
import { ButtonLink } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/States'
import { HomeHero } from '@/components/home/HomeHero'
import { HowItWorks } from '@/components/home/HowItWorks'
import { CategoryGrid } from '@/components/home/CategoryGrid'
import { MakersSection, type FeaturedMaker } from '@/components/home/MakersSection'
import { OpenRequests, type OpenRequest } from '@/components/home/OpenRequests'
import { TrustSection, MakerCta } from '@/components/home/TrustAndMakerCta'

const metadata: Metadata = {
  title: { absolute: '3DPrintingBG — Маркетплейс за 3D принтиране в България' },
  description: 'Купувай и продавай 3D принтери, филамент, смола и 3D принтирани изделия от местни продавачи в цяла България. Сравни обяви и пиши директно на магазина.',
  alternates: { canonical: '/' },
}

export const revalidate = 60

interface SearchParams { category?: string; sub?: string; q?: string; tab?: string; deactivated?: string; account_deleted?: string; page?: string }

export async function generateMetadata({ searchParams }: { searchParams: Promise<SearchParams> }): Promise<Metadata> {
  const params = await searchParams
  const page = catalogPage(params.page) ?? 1
  const filtered = Boolean(params.q || params.category || params.sub || params.deactivated || params.account_deleted || params.tab === 'stores')
  const canonical = filtered ? '/' : catalogHref('/', {}, page)

  return {
    ...metadata,
    title: page > 1 && !filtered ? `Обяви за 3D принтиране — страница ${page}` : metadata.title,
    alternates: { canonical },
    robots: filtered ? { index: false, follow: true } : undefined,
  }
}

const PAGE_SIZE = 15

// Публични данни, които почти не се променят — кешират се и не удрят базата на всяко зареждане
const getCategories = unstable_cache(async () => {
  const { data, error } = await createAdminClient().from('categories').select('*').order('sort_order')
  if (error) throw new Error('Unable to load public categories', { cause: error })
  return data ?? []
}, ['home-categories'], { revalidate: 300 })

const getHeroStats = unstable_cache(async () => {
  const admin = createAdminClient()
  const [{ count: shopCount }, { count: listingCount }, { data: cityRows }] = await Promise.all([
    admin.from('shops').select('id', { count: 'exact', head: true }).eq('is_active', true),
    admin.from('listings').select('id', { count: 'exact', head: true }).eq('is_active', true).eq('is_request_order', false),
    admin.from('shops').select('city').eq('is_active', true).not('city', 'is', null),
  ])
  const cityNames = [...new Set((cityRows ?? []).map(r => r.city?.trim().toLowerCase()).filter((c): c is string => Boolean(c)))]
  return { shopCount: shopCount ?? 0, listingCount: listingCount ?? 0, cityCount: cityNames.length, cityNames }
}, ['home-stats-v2'], { revalidate: 300 })

// Landing-page showcase: real shops with products and the latest open requests.
// A failure here only hides these sections; the catalog below still renders.
const getShowcase = unstable_cache(async () => {
  const admin = createAdminClient()
  const [shops, requests] = await Promise.all([
    admin.from('shops')
      .select('id, name, slug, logo_url, city, description, rating, review_count, total_sales')
      .eq('is_active', true)
      .order('rating', { ascending: false })
      .order('total_sales', { ascending: false })
      .limit(24),
    admin.from('requests')
      .select('id, title, city, budget_min, budget_max, currency, created_at, category:categories(name)')
      .eq('status', 'open')
      .order('created_at', { ascending: false })
      .limit(3),
  ])
  if (shops.error) console.error('Home showcase: shops unavailable', shops.error.code)
  if (requests.error) console.error('Home showcase: requests unavailable', requests.error.code)

  const shopRows = shops.data ?? []
  const counts = new Map<string, number>()
  if (shopRows.length) {
    const { data: listingRows } = await admin.from('listings').select('shop_id')
      .eq('is_active', true).eq('is_request_order', false).in('shop_id', shopRows.map(shop => shop.id))
    for (const row of listingRows ?? []) counts.set(row.shop_id, (counts.get(row.shop_id) ?? 0) + 1)
  }

  const ranked: FeaturedMaker[] = shopRows
    .map(shop => ({ ...shop, rating: Number(shop.rating ?? 0), review_count: shop.review_count ?? 0, total_sales: shop.total_sales ?? 0, listing_count: counts.get(shop.id) ?? 0 }))
    .sort((a, b) =>
      Number(b.review_count > 0) - Number(a.review_count > 0) ||
      b.rating - a.rating || b.total_sales - a.total_sales || b.listing_count - a.listing_count)
  const withProducts = ranked.filter(shop => shop.listing_count > 0)
  const makers = (withProducts.length >= 3 ? withProducts : ranked).slice(0, 6)

  return { makers, requests: (requests.data ?? []) as unknown as OpenRequest[] }
}, ['home-showcase'], { revalidate: 60 })

export default async function HomePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams
  const tab = params.tab ?? 'listings'
  const page = catalogPage(params.page)
  if (page === null || (tab !== 'listings' && tab !== 'stores') || (tab === 'stores' && page > 1)) notFound()
  if (params.q !== undefined && typeof params.q !== 'string') notFound()
  // Категории и статистики от кеша, паралелно
  const landing = tab === 'listings' && page === 1 && !params.q && params.category === undefined && params.sub === undefined
  const [allCategories, heroStats, showcase] = await Promise.all([
    getCategories(),
    getHeroStats(),
    landing ? getShowcase() : null,
  ])
  const { shopCount, cityCount, cityNames } = heroStats
  const makerCities = BULGARIAN_CITIES
    .filter(city => cityNames.some(name => name.includes(city.name.toLowerCase())))
    .slice(0, 12)

  const parentCats = allCategories?.filter(c => !c.parent_id) ?? []
  const subCats = allCategories?.filter(c => c.parent_id) ?? []

  const selectedSub = subCats.find(category => category.slug === params.sub)
  const parent = parentCats.find(category => params.category === undefined
    ? category.id === selectedSub?.parent_id
    : category.slug === params.category)
  const scope = parent ? categoryScope(allCategories, parent, params.sub) : null
  if ((params.category !== undefined || params.sub !== undefined) && !scope) notFound()

  const getFeed = unstable_cache(
    async (q: string, categoryIds: string[], pg: number, withShops: boolean) => {
      const db = createAdminClient()
      const results = () => {
        let query = db.from('listings')
          .select('*, shop:shops!inner(id, name, city, rating, is_active), category:categories(id, name, slug)', { count: 'exact' })
          .eq('is_active', true)
          .eq('shop.is_active', true)
          .eq('is_request_order', false)

        if (q) query = query.textSearch('title', q, { type: 'websearch' })
        if (categoryIds.length) query = query.in('category_id', categoryIds)
        return query
      }

      const from = (pg - 1) * PAGE_SIZE
      if (pg > 1) {
        const { count, error } = await results().range(0, 0)
        if (error && error.code !== 'PGRST103') throw new Error('Unable to count public listings', { cause: error })
        if (from >= (count ?? 0)) return null
      }

      const [{ data: listings, count, error }, shops] = await Promise.all([
        results().order('promo_rank', { ascending: false }).order('created_at', { ascending: false }).order('id')
          .range(from, from + PAGE_SIZE - 1),
        withShops ? db.from('shops').select('*, plan:plans(name)').eq('is_active', true)
          .order('rating', { ascending: false }).limit(12) : null,
      ])
      if (error?.code === 'PGRST103' && pg > 1) return null
      if (error || shops?.error) throw new Error('Unable to load the public catalog', { cause: error ?? shops?.error })
      return { listings: listings ?? [], count: count ?? 0, shops: shops?.data ?? null }
    },
    ['home-feed-seo'],
    { revalidate: 60 },
  )

  const feed = await getFeed(params.q ?? '', scope?.map(category => category.id) ?? [], page, tab === 'stores')
  if (!feed) notFound()
  const listings = feed.listings as unknown as Listing[]
  const listingTotal = feed.count
  const shops = feed.shops as unknown as Shop[] | null
  const totalPages = Math.max(1, Math.ceil(listingTotal / PAGE_SIZE))
  const list = params.q?.trim() ? 'search_results' : 'marketplace'
  const filters = { category: params.category, sub: params.sub, q: params.q }
  const pageHref = (n: number) => catalogHref('/', filters, n)

  const selectedSubName = parent ? subCats.find(category => category.parent_id === parent.id && category.slug === params.sub)?.name : undefined
  const catalogTitle = tab === 'stores'
    ? 'Онлайн магазини'
    : params.q?.trim()
      ? `Резултати за „${params.q.trim()}“`
      : parent
        ? [parent.name, selectedSubName].filter(Boolean).join(' · ')
        : 'Готови изделия'

  const tabs = (
    <div role="tablist" aria-label="Изглед на каталога" className="inline-flex rounded-lg border border-line bg-subtle p-1">
      {[
        { label: 'Изделия', key: 'listings' },
        { label: 'Магазини', key: 'stores' },
      ].map(t => (
        <Link
          key={t.key}
          role="tab"
          aria-selected={tab === t.key}
          href={catalogHref('/', { ...filters, tab: t.key === 'stores' ? t.key : undefined })}
          className={cn(
            'inline-flex h-9 items-center rounded-md px-4 text-sm font-medium transition-colors',
            tab === t.key ? 'bg-white text-ink shadow-xs' : 'text-muted hover:text-ink',
          )}
        >
          {t.label}
        </Link>
      ))}
    </div>
  )

  const pagerClass = 'inline-flex h-10 items-center rounded-lg border border-line-strong bg-white px-4 text-sm font-medium text-ink transition-colors hover:border-ink'

  return (
    <div>
      {(params.deactivated === '1' || params.account_deleted === '1') && (
        <Container className="pt-6">
          <div role="status" className="mx-auto flex max-w-3xl items-center gap-3 rounded-xl border border-success/20 bg-success-soft px-5 py-3.5 text-sm font-medium text-success">
            <CheckCircle2 size={18} aria-hidden="true" className="shrink-0" />
            {params.account_deleted === '1'
              ? 'Акаунтът ти беше изтрит завинаги. Съжаляваме, че си тръгваш!'
              : 'Акаунтът ти е временно затворен. Влез отново по всяко време, за да върнеш всичко.'}
          </div>
        </Container>
      )}

      {landing && (
        <>
          <HomeHero />
          <HowItWorks />
          <CategoryGrid parents={parentCats as Category[]} subcategories={subCats as Category[]} />
        </>
      )}

      {/* Catalog: ready-made products (and the shops tab). Same URLs, filters and pagination as before. */}
      <section id="catalog" aria-labelledby="catalog-title"
        className={cn(landing ? 'border-t border-line py-16 md:py-24' : 'pt-10 pb-16 md:pt-14 md:pb-20')}>
        <Container>
          {landing ? (
            <SectionHeader
              id="catalog-title"
              eyebrow="Каталог"
              title="Готови изделия"
              description="3D принтирани изделия, принтери, материали и части от магазините в платформата."
              action={tabs}
            />
          ) : (
            <div className="mb-8 flex flex-col gap-6 md:mb-10">
              <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
                <div>
                  <p className="eyebrow mb-3">Каталог</p>
                  <h1 id="catalog-title" className="text-3xl leading-tight font-semibold text-ink md:text-4xl">
                    {catalogTitle}
                  </h1>
                  {tab === 'listings' && (
                    <p className="mt-2 text-sm text-muted">
                      {listingTotal} {listingTotal === 1 ? 'резултат' : 'резултата'}
                      {page > 1 && ` · страница ${page} от ${totalPages}`}
                    </p>
                  )}
                </div>
                {tabs}
              </div>
              <div className="max-w-xl"><SearchBar defaultValue={params.q} /></div>
            </div>
          )}

          {tab === 'listings' && (
            <div className="mb-8">
              <Suspense>
                <CategoryBar
                  categories={parentCats as Category[]}
                  subCategories={subCats as Category[]}
                  activeCategory={params.category}
                  activeSub={params.sub}
                />
              </Suspense>
            </div>
          )}

          {tab === 'listings' ? (
            <>
              {list === 'search_results' && page === 1 && <SearchImpression area="listings" count={listingTotal} />}
              {listings && listings.length > 0 ? (
                <>
                  <CatalogListImpression list={list} ids={listings.map(l => l.id)} />
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
                    {listings.map((l, index) => (
                      <ListingCard key={l.id} listing={l} list={list} index={index} />
                    ))}
                  </div>

                  {totalPages > 1 && (
                    <nav aria-label="Страници" className="mt-10 flex items-center justify-center gap-3">
                      {page > 1 && <Link href={pageHref(page - 1)} className={pagerClass}>← Назад</Link>}
                      <span className="px-2 text-sm text-muted">
                        Страница {page} от {totalPages}
                      </span>
                      {page < totalPages && <Link href={pageHref(page + 1)} className={pagerClass}>Напред →</Link>}
                    </nav>
                  )}
                </>
              ) : (
                <EmptyState
                  icon={<PencilRuler size={20} aria-hidden="true" />}
                  title="Няма намерени изделия"
                  description="Опитай с други думи или друга категория. Ако търсиш нещо специфично, опиши го в заявка и производителите ще ти изпратят оферти."
                  action={
                    <ButtonLink href="/requests/new" variant="accent" trailing={<ArrowRight size={16} aria-hidden="true" />}>
                      Заяви изработка
                    </ButtonLink>
                  }
                />
              )}
            </>
          ) : shops && shops.length > 0 ? (
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {shops.map(shop => (
                <li key={shop.id}>
                  <Link href={`/stores/${shop.slug}`}
                    className="flex h-full flex-col rounded-xl border border-line bg-white p-5 transition-[border-color,box-shadow] duration-200 hover:border-line-strong hover:shadow-raised sm:p-6">
                    <div className="flex items-center gap-3.5">
                      <span className="relative inline-flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-sand font-semibold text-ink">
                        {shop.logo_url
                          ? <Image src={shop.logo_url} alt={`${shop.name} лого`} fill sizes="48px" className="object-cover" />
                          : shop.name.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-base font-semibold text-ink">{shop.name}</span>
                        {shop.city && (
                          <span className="mt-0.5 flex items-center gap-1 text-sm text-muted"><MapPin size={13} aria-hidden="true" /> {shop.city}</span>
                        )}
                      </span>
                    </div>
                    <p className="mt-4 mb-5 line-clamp-2 text-sm text-muted">{shop.description ?? 'Без описание'}</p>
                    <dl className="mt-auto grid grid-cols-2 gap-2 border-t border-line pt-4 text-sm">
                      <div>
                        <dt className="text-xs text-muted">Продажби</dt>
                        <dd className="mt-0.5 font-semibold text-ink">{shop.total_sales}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted">Рейтинг</dt>
                        <dd className="mt-0.5 flex items-center gap-1 font-semibold text-ink">
                          {shop.rating > 0 ? <><Star size={13} className="fill-gold text-gold" aria-hidden="true" />{shop.rating.toFixed(1)}</> : '—'}
                        </dd>
                      </div>
                    </dl>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="Все още няма магазини" description="Магазините ще се появят тук, щом бъдат одобрени." />
          )}
        </Container>
      </section>

      {tab === 'listings' && <RecentlyViewedSection />}

      {landing && showcase && (
        <>
          <MakersSection makers={showcase.makers} shopCount={shopCount} cityCount={cityCount} cities={makerCities} />
          <OpenRequests requests={showcase.requests} />
          <TrustSection />
          <MakerCta />
        </>
      )}
    </div>
  )
}
