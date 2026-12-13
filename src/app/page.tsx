import { Suspense } from 'react'
import { unstable_cache } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { ListingCard } from '@/components/listings/ListingCard'
import { CategoryBar } from '@/components/listings/CategoryBar'
import { RecentlyViewedSection } from '@/components/listings/RecentlyViewedSection'
import { SearchBar } from '@/components/search/SearchBar'
import Link from 'next/link'
import Image from 'next/image'
import type { Listing, Shop, Category } from '@/types'
import type { Metadata } from 'next'
import { CatalogListImpression, SearchImpression } from '@/components/analytics/CatalogAnalytics'

export const metadata: Metadata = {
  title: { absolute: '3DPrintingBG — Маркетплейс за 3D принтиране в България' },
  description: 'Купувай и продавай 3D принтери, филамент, смола и 3D принтирани изделия от местни продавачи в цяла България. Сравни обяви и пиши директно на магазина.',
  alternates: { canonical: '/' },
}

export const revalidate = 60

interface SearchParams { category?: string; sub?: string; q?: string; tab?: string; deactivated?: string; account_deleted?: string; page?: string }

const PAGE_SIZE = 15

// Публични данни, които почти не се променят — кешират се и не удрят базата на всяко зареждане
const getCategories = unstable_cache(async () => {
  const { data } = await createAdminClient().from('categories').select('*').order('sort_order')
  return data ?? []
}, ['home-categories'], { revalidate: 300 })

const getHeroStats = unstable_cache(async () => {
  const admin = createAdminClient()
  const [{ count: shopCount }, { count: listingCount }, { data: cityRows }] = await Promise.all([
    admin.from('shops').select('id', { count: 'exact', head: true }).eq('is_active', true),
    admin.from('listings').select('id', { count: 'exact', head: true }).eq('is_active', true).eq('is_request_order', false),
    admin.from('shops').select('city').eq('is_active', true).not('city', 'is', null),
  ])
  const cityCount = new Set((cityRows ?? []).map(r => r.city?.trim().toLowerCase()).filter(Boolean)).size
  return { shopCount: shopCount ?? 0, listingCount: listingCount ?? 0, cityCount }
}, ['home-stats'], { revalidate: 300 })

export default async function HomePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams
  const tab = params.tab ?? 'listings'
  // Категории и статистики от кеша, паралелно
  const [allCategories, heroStats] = await Promise.all([getCategories(), getHeroStats()])
  const { shopCount, listingCount, cityCount } = heroStats

  const parentCats = allCategories?.filter(c => !c.parent_id) ?? []
  const subCats = allCategories?.filter(c => c.parent_id) ?? []

  const page = Math.max(1, parseInt(params.page ?? '1', 10) || 1)

  // Обявите/магазините са публични данни — кешират се 60 сек. по комбинация от филтри,
  // затова повторните зареждания са мигновени и не удрят базата.
  const getFeed = unstable_cache(
    async (q: string, sub: string, category: string, pg: number, withShops: boolean) => {
      const db = createAdminClient()
      const from = (pg - 1) * PAGE_SIZE
      const to = from + PAGE_SIZE - 1

      let listingsQuery = db
        .from('listings')
        .select('*, shop:shops!inner(id, name, city, rating, is_active), category:categories(id, name, slug)', { count: 'exact' })
        .eq('is_active', true)
        .eq('shop.is_active', true)
        .eq('is_request_order', false)
        .order('promo_rank', { ascending: false })
        .order('created_at', { ascending: false })
        .range(from, to)

      if (q) listingsQuery = listingsQuery.textSearch('title', q, { type: 'websearch' })
      if (sub) {
        const cat = allCategories.find(c => c.slug === sub)
        if (cat) listingsQuery = listingsQuery.eq('category_id', cat.id)
      } else if (category) {
        const parent = allCategories.find(c => c.slug === category)
        if (parent) {
          const childIds = allCategories.filter(c => c.parent_id === parent.id).map(c => c.id)
          if (childIds.length > 0) listingsQuery = listingsQuery.in('category_id', [parent.id, ...childIds])
        }
      }

      const shopsQuery = withShops
        ? db.from('shops').select('*, plan:plans(name)').eq('is_active', true).order('rating', { ascending: false }).limit(12)
        : null

      const [{ data: listings, count, error }, shopsRes] = await Promise.all([
        listingsQuery,
        shopsQuery ?? Promise.resolve({ data: null }),
      ])
      return { listings: listings ?? [], count: count ?? 0, shops: shopsRes.data, failed: Boolean(error) }
    },
    ['home-feed'],
    { revalidate: 60 },
  )

  const feed = await getFeed(params.q ?? '', params.sub ?? '', params.category ?? '', page, tab === 'stores')
  const listings = feed.listings as unknown as Listing[]
  const listingTotal = feed.count
  const shops = feed.shops as unknown as Shop[] | null
  const totalPages = Math.max(1, Math.ceil((listingTotal ?? 0) / PAGE_SIZE))
  const list = params.q?.trim() ? 'search_results' : 'marketplace'

  const pageHref = (n: number) => {
    const qs = new URLSearchParams()
    if (params.category) qs.set('category', params.category)
    if (params.sub) qs.set('sub', params.sub)
    if (params.q) qs.set('q', params.q)
    if (n > 1) qs.set('page', String(n))
    const s = qs.toString()
    return s ? `/?${s}` : '/'
  }

  return (
    <div>
      {(params.deactivated === '1' || params.account_deleted === '1') && (
        <div className="px-4 pt-4 max-w-3xl mx-auto">
          <div className="rounded-xl px-5 py-3.5 text-sm text-center font-semibold"
            style={{ background: 'rgba(34,197,94,0.1)', color: '#22c55e', border: '1px solid rgba(34,197,94,0.2)' }}>
            {params.account_deleted === '1'
              ? 'Акаунтът ти беше изтрит завинаги. Съжаляваме, че си тръгваш!'
              : 'Акаунтът ти е временно затворен. Влез отново по всяко време, за да върнеш всичко.'}
          </div>
        </div>
      )}
      {/* Hero */}
      <section
        className="border-b py-7 md:py-9 px-4 text-center"
        style={{ background: 'linear-gradient(180deg, rgba(240,138,36,0.12) 0%, rgba(14,165,233,0.04) 60%, transparent 100%)', borderColor: 'var(--border)' }}
      >
        <h1 className="text-3xl md:text-5xl font-black leading-tight mb-2 tracking-tight">
          Пазарът за{' '}
          <span style={{ color: 'var(--accent)' }}>3D принтиране</span>
        </h1>
        <p className="text-sm md:text-base mb-5 max-w-xl mx-auto" style={{ color: 'var(--muted)' }}>
          Купувай и продавай филамент, принтери и 3D принтирани продукти
        </p>
        <SearchBar defaultValue={params.q} />

        {(shopCount ?? 0) > 0 && (
          <div className="flex items-center justify-center gap-6 sm:gap-10 mt-5 flex-wrap">
            <div className="text-center">
              <div className="text-2xl font-black" style={{ color: 'var(--accent)' }}>{shopCount}</div>
              <div className="text-xs" style={{ color: 'var(--muted)' }}>{shopCount === 1 ? 'магазин' : 'магазина'}</div>
            </div>
            <div className="text-center">
              <div className="text-2xl font-black" style={{ color: 'var(--accent)' }}>{listingCount ?? 0}</div>
              <div className="text-xs" style={{ color: 'var(--muted)' }}>{listingCount === 1 ? 'обява' : 'обяви'}</div>
            </div>
            {cityCount > 0 && (
              <div className="text-center">
                <div className="text-2xl font-black" style={{ color: 'var(--accent)' }}>{cityCount}</div>
                <div className="text-xs" style={{ color: 'var(--muted)' }}>{cityCount === 1 ? 'град' : 'града'}</div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Category chips */}
      <Suspense>
        <CategoryBar
          categories={parentCats as Category[]}
          subCategories={subCats as Category[]}
          activeCategory={params.category}
          activeSub={params.sub}
        />
      </Suspense>

      {/* Tabs */}
      <div
        className="px-4 max-w-7xl mx-auto flex gap-1 border-b mt-4"
        style={{ borderColor: 'var(--border)' }}
      >
        {[
          { label: 'Обяви', key: 'listings' },
          { label: 'Онлайн магазини', key: 'stores' },
        ].map(t => (
          <Link
            key={t.key}
            href={`/?tab=${t.key}${params.category ? `&category=${params.category}` : ''}${params.q ? `&q=${params.q}` : ''}`}
            className="px-5 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-colors"
            style={{
              color: tab === t.key ? 'var(--accent)' : 'var(--muted)',
              borderBottomColor: tab === t.key ? 'var(--accent)' : 'transparent',
            }}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {/* Content */}
      <div className="max-w-7xl mx-auto px-4 py-7">
        {tab === 'listings' ? (
          <>
            {list === 'search_results' && page === 1 && !feed.failed && <SearchImpression area="listings" count={listingTotal} />}
            {listings && listings.length > 0 ? (
              <>
                <CatalogListImpression list={list} ids={listings.map(l => l.id)} />
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                  {listings.map((l, index) => (
                    <ListingCard key={l.id} listing={l} list={list} index={index} />
                  ))}
                </div>

                {totalPages > 1 && (
                  <div className="flex items-center justify-center gap-2 mt-8">
                    <Link
                      href={pageHref(page - 1)}
                      aria-disabled={page <= 1}
                      className="px-4 py-2 rounded-lg text-sm font-semibold transition-colors"
                      style={{
                        color: page <= 1 ? 'var(--muted)' : 'var(--text)',
                        background: 'var(--card)',
                        border: '1px solid var(--border)',
                        pointerEvents: page <= 1 ? 'none' : 'auto',
                        opacity: page <= 1 ? 0.5 : 1,
                      }}
                    >
                      ← Назад
                    </Link>
                    <span className="text-sm px-3" style={{ color: 'var(--muted)' }}>
                      Страница {page} от {totalPages}
                    </span>
                    <Link
                      href={pageHref(page + 1)}
                      aria-disabled={page >= totalPages}
                      className="px-4 py-2 rounded-lg text-sm font-semibold transition-colors"
                      style={{
                        color: page >= totalPages ? 'var(--muted)' : 'var(--text)',
                        background: 'var(--card)',
                        border: '1px solid var(--border)',
                        pointerEvents: page >= totalPages ? 'none' : 'auto',
                        opacity: page >= totalPages ? 0.5 : 1,
                      }}
                    >
                      Напред →
                    </Link>
                  </div>
                )}
              </>
            ) : (
              <div className="text-center py-24" style={{ color: 'var(--muted)' }}>
                <p className="font-semibold">Няма намерени обяви</p>
                <p className="text-sm mt-1">Опитай с различни ключови думи</p>
              </div>
            )}
          </>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {shops?.map(shop => (
              <Link key={shop.id} href={`/stores/${shop.slug}`}>
                <div
                  className="rounded-2xl border p-6 transition-all hover:-translate-y-0.5 cursor-pointer"
                  style={{ background: 'var(--card)', borderColor: 'var(--border)' }}
                >
                  <div className="w-14 h-14 rounded-xl flex items-center justify-center text-2xl mb-3 overflow-hidden relative flex-shrink-0"
                    style={{ background: shop.logo_url ? 'var(--bg3)' : 'linear-gradient(135deg, #6366f1, #8b5cf6)' }}>
                    {shop.logo_url
                      ? <Image src={shop.logo_url} alt={`${shop.name} лого`} fill className="object-cover" />
                      : null
                    }
                  </div>
                  <h3 className="text-base font-bold mb-1">{shop.name}</h3>
                  <p className="text-xs mb-3 line-clamp-2" style={{ color: 'var(--muted)' }}>
                    {shop.description ?? 'Без описание'}
                  </p>
                  <div className="flex gap-5">
                    <div>
                      <div className="text-lg font-black" style={{ color: 'var(--accent)' }}>{shop.total_sales}</div>
                      <div className="text-xs" style={{ color: 'var(--muted)' }}>Продажби</div>
                    </div>
                    <div>
                      <div className="text-lg font-black" style={{ color: 'var(--accent)' }}>
                        {shop.rating > 0 ? shop.rating.toFixed(1) : '—'}
                      </div>
                      <div className="text-xs" style={{ color: 'var(--muted)' }}>Рейтинг </div>
                    </div>
                    {shop.city && (
                      <div>
                        <div className="text-sm font-semibold">{shop.city}</div>
                        <div className="text-xs" style={{ color: 'var(--muted)' }}>Локация</div>
                      </div>
                    )}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>

      {tab === 'listings' && <RecentlyViewedSection />}
    </div>
  )
}
