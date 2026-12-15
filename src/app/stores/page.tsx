import { Suspense } from 'react'
import { createClient } from '@/lib/supabase/server'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import Image from 'next/image'
import { MapPin, Star, Package, ShoppingBag, Search } from 'lucide-react'
import type { Metadata } from 'next'
import { StoreFilters } from '@/components/stores/StoreFilters'
import { VerifiedSellerBadge } from '@/components/shops/VerifiedSellerBadge'
import { SearchImpression } from '@/components/analytics/CatalogAnalytics'
import { unstable_cache } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { cn } from '@/lib/utils'

// "Производители": shops that take custom work — they list a service in the "Услуги" category
// tree or have sent at least one offer on a buyer's request. Derived from real records only.
const getMakerShopIds = unstable_cache(async () => {
  const admin = createAdminClient()
  const { data: categories, error } = await admin.from('categories').select('id, slug, parent_id')
  if (error) throw new Error('Unable to load categories', { cause: error })
  const root = (categories ?? []).find(category => category.slug === 'uslugi')
  const serviceIds = root ? (categories ?? []).filter(c => c.id === root.id || c.parent_id === root.id).map(c => c.id) : []
  const [services, offers] = await Promise.all([
    serviceIds.length
      ? admin.from('listings').select('shop_id').eq('is_active', true).eq('is_request_order', false).in('category_id', serviceIds).limit(5000)
      : Promise.resolve({ data: [] as { shop_id: string }[], error: null }),
    admin.from('request_offers').select('shop_id').limit(5000),
  ])
  if (services.error || offers.error) throw new Error('Unable to load maker activity', { cause: services.error ?? offers.error })
  return [...new Set([...(services.data ?? []), ...(offers.data ?? [])].map(row => row.shop_id))]
}, ['maker-shop-ids'], { revalidate: 300 })

export const revalidate = 60

const metadata: Metadata = {
  title: 'Онлайн магазини',
  description: 'Разгледай всички магазини за 3D принтиране, филамент и принтери в 3DPrintingBG.',
  alternates: { canonical: '/stores' },
}

interface SearchParams { q?: string; city?: string; sort?: string; invoice?: string; type?: string }

export async function generateMetadata({ searchParams }: { searchParams: Promise<SearchParams> }): Promise<Metadata> {
  const params = await searchParams
  const filtered = params.q || params.city || params.sort || params.invoice || params.type
  return filtered ? { ...metadata, robots: { index: false, follow: true } } : metadata
}

export default async function StoresPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams
  if ([params.q, params.city, params.sort, params.invoice, params.type].some(value => value !== undefined && typeof value !== 'string')) notFound()
  if (params.type !== undefined && params.type !== 'makers') notFound()
  const makers = params.type === 'makers'
  const makerIds = makers ? await getMakerShopIds() : null
  const supabase = await createClient()

  let query = supabase
    .from('shops')
    .select('*, plan:plans(name, id)')
    .eq('is_active', true)

  if (typeof params.city === 'string' && params.city) {
    query = query.ilike('city', params.city.replace(/[\\%_]/g, character => `\\${character}`))
  }

  if (typeof params.q === 'string' && params.q) {
    const search = params.q.replace(/[\\%_]/g, character => `\\${character}`)
    query = query.ilike('name', `%${search}%`)
  }

  if (makerIds) query = query.in('id', makerIds.length ? makerIds : ['00000000-0000-0000-0000-000000000000'])

  if (params.invoice === '1') {
    query = query.not('eik', 'is', null)
  }

  // "Най-много обяви" sorts client-side below (not a shops column) —
  // everything else can be ordered directly by Supabase.
  if (params.sort === 'sales') {
    query = query.order('total_sales', { ascending: false })
  } else if (params.sort !== 'listings') {
    query = query.order('rating', { ascending: false })
  }

  const { data: shopsRaw, error: searchError } = await query.limit(48)

  if (searchError) throw searchError

  // Count active listings per shop (shown alongside sales)
  const shopIds = (shopsRaw ?? []).map(s => s.id)
  const listingCounts = new Map<string, number>()
  if (shopIds.length > 0) {
    const { data: listingRows } = await supabase
      .from('listings')
      .select('shop_id')
      .eq('is_active', true)
      .in('shop_id', shopIds)

    for (const row of listingRows ?? []) {
      listingCounts.set(row.shop_id, (listingCounts.get(row.shop_id) ?? 0) + 1)
    }
  }

  const shops = params.sort === 'listings'
    ? [...(shopsRaw ?? [])].sort((a, b) => (listingCounts.get(b.id) ?? 0) - (listingCounts.get(a.id) ?? 0))
    : shopsRaw

  // Get unique cities for filter
  const { data: allShops } = await supabase
    .from('shops')
    .select('city')
    .eq('is_active', true)
    .not('city', 'is', null)

  const cities = [...new Set(allShops?.map(s => s.city).filter(Boolean))].sort()

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      {typeof params.q === 'string' && params.q.trim() && <SearchImpression area="stores" count={shops?.length ?? 0} />}
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-3xl font-semibold text-ink mb-2">{makers ? 'Производители' : 'Онлайн магазини'}</h1>
        <p className="text-sm max-w-2xl" style={{ color: 'var(--muted)' }}>
          {makers
            ? `${shops?.length ?? 0} ${shops?.length === 1 ? 'магазин изпълнява' : 'магазина изпълняват'} поръчки по заявка: предлагат услуги за 3D печат или вече са изпратили оферта по заявка.`
            : `${shops?.length ?? 0} магазина в платформата`}
        </p>
        <div role="tablist" aria-label="Вид магазини" className="mt-5 inline-flex rounded-lg border border-line bg-subtle p-1">
          {[{ href: '/stores', label: 'Всички магазини', active: !makers }, { href: '/stores?type=makers', label: 'Изпълняват поръчки', active: makers }].map(tab => (
            <Link key={tab.href} href={tab.href} role="tab" aria-selected={tab.active}
              className={cn('inline-flex h-9 items-center rounded-md px-4 text-sm font-medium transition-colors',
                tab.active ? 'bg-white text-ink shadow-xs' : 'text-muted hover:text-ink')}>
              {tab.label}
            </Link>
          ))}
        </div>
      </div>

      {/* Search + Filters */}
      <div className="flex flex-col sm:flex-row gap-3 mb-8">
        <form action="/stores" method="GET" className="flex flex-1 gap-3">
          {makers && <input type="hidden" name="type" value="makers" />}
          <div
            className="flex flex-1 rounded-xl overflow-hidden"
            style={{ background: 'var(--bg2)', border: '1.5px solid var(--border)' }}
          >
            <span className="flex items-center pl-4" style={{ color: 'var(--muted)' }}>
              <Search size={16} />
            </span>
            <input
              name="q"
              defaultValue={params.q}
              className="flex-1 bg-transparent px-3 py-3 text-sm outline-none"
              style={{ color: 'var(--text)' }}
              placeholder="Търси магазин..."
            />
          </div>

          {cities.length > 0 && (
            <select
              name="city"
              defaultValue={params.city ?? ''}
              className="rounded-xl px-4 py-3 text-sm outline-none appearance-none"
              style={{ background: 'var(--bg2)', border: '1.5px solid var(--border)', color: 'var(--text)', minWidth: '140px' }}
            >
              <option value="">Всички градове</option>
              {cities.map(city => (
                <option key={city} value={city!}>{city}</option>
              ))}
            </select>
          )}

          <button
            type="submit"
            className="px-5 py-3 rounded-xl text-sm font-bold"
            style={{ background: 'var(--accent)', color: 'var(--on-accent)', border: 'none' }}
          >
            Търси
          </button>
        </form>
      </div>

      <Suspense fallback={null}>
        <StoreFilters />
      </Suspense>

      {/* Grid */}
      {shops && shops.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {shops.map(shop => (
            <Link key={shop.id} href={`/stores/${shop.slug}`} className="h-full">
              <div
                className="rounded-2xl border p-5 h-full flex flex-col transition-all duration-200 hover:-translate-y-0.5 cursor-pointer"
                style={{ background: 'var(--card)', borderColor: 'var(--border)' }}
              >
                {/* Avatar */}
                <div
                  className="w-14 h-14 rounded-2xl flex items-center justify-center text-2xl mb-4 overflow-hidden relative flex-shrink-0"
                  style={{ background: shop.logo_url ? 'var(--bg3)' : 'var(--bg3)' }}
                >
                  {shop.logo_url
                    ? <Image src={shop.logo_url} alt={`${shop.name} лого`} fill sizes="56px" className="object-cover" />
                    : null
                  }
                </div>

                {/* Name + Plan */}
                <div className="flex items-start justify-between gap-2 mb-1">
                  <h3 className="font-bold text-base leading-tight">{shop.name}</h3>
                  {shop.plan?.id !== 'free' && (
                    <span
                      className="text-xs font-bold px-2 py-0.5 rounded-full flex-shrink-0"
                      style={{ background: 'rgba(122,90,30,0.15)', color: 'var(--accent)' }}
                    >
                      {shop.plan?.name}
                    </span>
                  )}
                </div>

                {shop.stripe_connect_charges_enabled && (
                  <div className="mb-1">
                    <VerifiedSellerBadge />
                  </div>
                )}

                {/* Description */}
                {shop.description && (
                  <p className="text-xs leading-relaxed mb-3 line-clamp-2" style={{ color: 'var(--muted)' }}>
                    {shop.description}
                  </p>
                )}

                {/* Meta */}
                <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-3">
                  {shop.rating > 0 && (
                    <span className="flex items-center gap-1 text-xs" style={{ color: 'var(--muted)' }}>
                      <Star size={11} className="fill-gold text-gold" />
                      {shop.rating.toFixed(1)}
                      <span style={{ color: 'var(--border)' }}>·</span>
                      {shop.review_count} ревюта
                    </span>
                  )}
                  {shop.city && (
                    <span className="flex items-center gap-1 text-xs" style={{ color: 'var(--muted)' }}>
                      <MapPin size={11} /> {shop.city}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-auto pt-3 border-t" style={{ borderColor: 'var(--border)' }}>
                  <div className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--muted)' }}>
                    <Package size={12} />
                    <span><strong style={{ color: 'var(--text)' }}>{listingCounts.get(shop.id) ?? 0}</strong> обяви</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--muted)' }}>
                    <ShoppingBag size={12} />
                    <span><strong style={{ color: 'var(--text)' }}>{shop.total_sales}</strong> продажби</span>
                  </div>
                  {shop.eik && (
                    <span className="text-xs" style={{ color: 'var(--green)' }}>Фактури</span>
                  )}
                </div>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <div
          className="rounded-2xl border p-20 text-center"
          style={{ background: 'var(--card)', borderColor: 'var(--border)' }}
        >
          <p className="font-bold text-lg mb-1">Няма намерени магазини</p>
          <p className="text-sm" style={{ color: 'var(--muted)' }}>
            Опитай с различно търсене или{' '}
            <Link href="/stores" style={{ color: 'var(--accent)' }}>виж всички</Link>
          </p>
        </div>
      )}

      <style>{`
        a { text-decoration: none; }
        .line-clamp-2 { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
      `}</style>
    </div>
  )
}
