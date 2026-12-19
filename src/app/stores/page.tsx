import { PromotedShops } from '@/components/ads/Promoted'
import { getPromotedShops } from '@/lib/ads-public'
import { createClient } from '@/lib/supabase/server'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import Image from 'next/image'
import { MapPin, Star, Search } from 'lucide-react'
import type { Metadata } from 'next'
import { buttonClass, ButtonLink } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/States'
import { CornerShopBadge } from '@/components/shops/ShopBadge'
import { SearchImpression } from '@/components/analytics/CatalogAnalytics'
import { unstable_cache } from 'next/cache'
import { LISTINGS_TAG, SHOPS_TAG } from '@/lib/cache-sync'
import { createAdminClient } from '@/lib/supabase/admin'
import { DIRECTORY_PAGE_SIZE, directoryPage, directoryUrl } from '@/lib/pagination'
import { DirectoryPagination } from '@/components/ui/DirectoryPagination'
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
}, ['maker-shop-ids'], { revalidate: 300, tags: [LISTINGS_TAG, SHOPS_TAG] })

const getStoreCities = unstable_cache(async () => {
  const { data, error } = await createAdminClient().from('shops').select('city').eq('is_active', true).not('city', 'is', null).limit(5000)
  if (error) throw new Error('Unable to load public cities')
  return [...new Set((data ?? []).map(s => s.city).filter(Boolean))].sort() as string[]
}, ['store-cities'], { revalidate: 300, tags: [SHOPS_TAG] })

export const revalidate = 60

const metadata: Metadata = {
  title: 'Онлайн магазини',
  description: 'Открий магазини за 3D принтери, филамент, готови изделия и 3D печат по поръчка в България. Разгледай профили и обяви в 3DPrintingBG.',
  alternates: { canonical: '/stores' },
}

interface SearchParams { q?: string; city?: string; sort?: string; invoice?: string; type?: string; page?: string }

export async function generateMetadata({ searchParams }: { searchParams: Promise<SearchParams> }): Promise<Metadata> {
  const params = await searchParams
  const filtered = params.q || params.city || params.sort || params.invoice || params.type
  const page = directoryPage(params.page) ?? 1
  return { ...metadata, alternates: { canonical: directoryUrl('/stores', {}, page) }, ...(filtered ? { robots: { index: false, follow: true } } : {}) }
}

export default async function StoresPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams
  const page = directoryPage(params.page)
  if (!page) notFound()
  if ([params.q, params.city, params.sort, params.invoice, params.type].some(value => value !== undefined && typeof value !== 'string')) notFound()
  if (params.type !== undefined && params.type !== 'makers') notFound()
  const makers = params.type === 'makers'
  const makerIds = makers ? await getMakerShopIds() : null
  const supabase = await createClient()

  let query = supabase
    .from('shops_public')
    .select('id, slug, name, description, logo_url, banner_url, city, phone, website, company_name, eik, rating, review_count, total_sales, is_active, created_at, verified_at, top_at, stripe_connect_charges_enabled, seller_type, declared_trader', { count: 'exact' })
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
  } else {
    query = query.order('rating', { ascending: false })
  }

  const { data: shopsRaw, count, error: searchError } = await query.order('id').range((page-1)*DIRECTORY_PAGE_SIZE, page*DIRECTORY_PAGE_SIZE-1)
  if (searchError?.code === 'PGRST103' || (page > 1 && (count ?? 0) <= (page-1)*DIRECTORY_PAGE_SIZE)) notFound()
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
  const cities = await getStoreCities()
  const promotedShops = await getPromotedShops('stores_shops', 4)

  const hasFilter = !!(params.q || params.city || params.sort || params.invoice)
  const control = 'h-11 rounded-lg border border-line-strong bg-white px-3.5 text-[15px] text-ink focus:border-ink focus:outline-none focus:ring-4 focus:ring-gold/15'

  return (
    <div className="store-directory mx-auto max-w-[1560px] px-4 py-6 sm:px-6 lg:px-10 md:py-8">
      {typeof params.q === 'string' && params.q.trim() && <SearchImpression area="stores" count={shops?.length ?? 0} />}

      <header className="directory-heading mb-6 border-b border-line pb-5">
        <p className="eyebrow mb-3">Продавачи</p>
        <h1 className="text-[32px] leading-tight font-semibold tracking-[-0.02em] text-ink">{makers ? 'Производители' : 'Магазини'}</h1>
        <p className="mt-2 max-w-2xl text-[15px] text-muted">
          {makers
            ? 'Магазини, които изпълняват поръчки по заявка: предлагат услуги за 3D печат или вече са изпратили оферта.'
            : 'Магазини за 3D изделия, принтери и материали от цялата страна.'}
        </p>
        <nav aria-label="Вид магазини" className="mt-5 inline-flex rounded-lg border border-line bg-subtle p-1">
          {[{ href: '/stores', label: 'Всички магазини', active: !makers }, { href: '/stores?type=makers', label: 'Изпълняват поръчки', active: makers }].map(tab => (
            <Link key={tab.href} href={tab.href} aria-current={tab.active ? 'page' : undefined}
              className={cn('inline-flex h-9 items-center rounded-md px-4 text-sm font-medium transition-colors', tab.active ? 'bg-white text-ink shadow-raised' : 'text-muted hover:text-ink')}>
              {tab.label}
            </Link>
          ))}
        </nav>
      </header>

      <form action="/stores" method="GET" role="search" aria-label="Филтри за магазини" className="mb-6 grid gap-3 rounded-lg border border-line bg-subtle p-3 md:grid-cols-[minmax(0,1fr)_200px_200px_auto_auto] md:items-center">
        {makers && <input type="hidden" name="type" value="makers" />}
        <div className="relative">
          <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input name="q" type="search" defaultValue={params.q} aria-label="Търси магазин" placeholder="Търси магазин по име" className={`${control} w-full pl-10`} />
        </div>
        <select name="city" defaultValue={params.city ?? ''} aria-label="Град" className={control}>
          <option value="">Всички градове</option>
          {cities.map(city => <option key={city} value={city!}>{city}</option>)}
        </select>
        <select name="sort" defaultValue={params.sort ?? ''} aria-label="Подредба" className={control}>
          <option value="">Най-високо оценени</option>
          <option value="listings">Обяви на страницата</option>
          <option value="sales">Най-много продажби</option>
        </select>
        <label className="flex h-11 items-center gap-2 px-1 text-sm text-ink">
          <input type="checkbox" name="invoice" value="1" defaultChecked={params.invoice === '1'} className="size-4 accent-[#0A0A0A]" /> С фактура
        </label>
        <button type="submit" className={buttonClass('primary', 'md')}>Приложи</button>
      </form>

      <PromotedShops items={promotedShops} wrap={false} />

      <p className="mb-4 text-sm text-muted" aria-live="polite">
        {count ?? 0} {shops?.length === 1 ? 'магазин' : 'магазина'}
        {hasFilter && <> · <Link href={makers ? '/stores?type=makers' : '/stores'} className="font-medium text-ink underline underline-offset-2">изчисти филтрите</Link></>}
      </p>

      {shops && shops.length > 0 ? (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shops.map(shop => (
            <li key={shop.id}>
              <Link href={`/stores/${shop.slug}`} className="directory-card relative flex h-full flex-col rounded-lg border border-line bg-white p-5 transition-colors hover:border-line-strong">
                <CornerShopBadge shop={shop} />
                <div className="flex items-start gap-3">
                  <span className="relative inline-flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-subtle text-base font-semibold text-muted">
                    {shop.logo_url ? <Image src={shop.logo_url} alt={`${shop.name} лого`} fill sizes="48px" className="object-cover" /> : shop.name.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate pr-20 font-medium text-ink">{shop.name}</h2>
                    <p className="mt-0.5 flex items-center gap-1 text-[13px] text-muted">
                      {shop.city && <><MapPin size={12} aria-hidden="true" />{shop.city}</>}
                    </p>
                  </div>
                </div>
                {shop.description && <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-muted">{shop.description}</p>}
                <dl className="mt-auto flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-3 text-[13px] text-muted" style={{ marginTop: 'auto' }}>
                  {shop.rating > 0 && <div className="flex items-center gap-1"><Star size={12} aria-hidden="true" className="fill-gold text-gold" /><dt className="sr-only">Оценка</dt><dd className="tabular-nums">{shop.rating.toFixed(1)} ({shop.review_count})</dd></div>}
                  <div><dt className="sr-only">Обяви</dt><dd><span className="font-medium text-ink tabular-nums">{listingCounts.get(shop.id) ?? 0}</span> обяви</dd></div>
                  {shop.total_sales > 0 && <div><dt className="sr-only">Продажби</dt><dd><span className="font-medium text-ink tabular-nums">{shop.total_sales}</span> продажби</dd></div>}
                  {shop.eik && <div><dd>Издава фактури</dd></div>}
                </dl>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="Няма намерени магазини" description="Опитай с друго търсене или махни част от филтрите." action={<ButtonLink href={makers ? '/stores?type=makers' : '/stores'} variant="secondary">Покажи всички</ButtonLink>} />
      )}
      <DirectoryPagination path="/stores" params={{ q: params.q, city: params.city, sort: params.sort, invoice: params.invoice, type: params.type }} page={page} count={count ?? 0} />
    </div>
  )
}
