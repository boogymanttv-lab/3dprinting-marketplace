import Link from 'next/link'
import { HomeAdFrame } from '@/components/ads/HomeAdFrame'
import { unstable_cache } from 'next/cache'
import { LISTINGS_TAG, SHOPS_TAG } from '@/lib/cache-sync'
import { notFound, permanentRedirect } from 'next/navigation'
import type { Metadata } from 'next'
import { ArrowRight, CheckCircle2 } from 'lucide-react'
import { createAdminClient } from '@/lib/supabase/admin'
import { hasMalformedLegacyCategory, legacyHomeCatalogTarget, type RawParams } from '@/lib/catalog'
import { ListingCard } from '@/components/listings/ListingCard'
import { CatalogListImpression } from '@/components/analytics/CatalogAnalytics'
import type { Listing } from '@/types'
import { Container } from '@/components/ui/Layout'
import { HomeHero } from '@/components/home/HomeHero'
import { HowItWorks } from '@/components/home/HowItWorks'
import { MakersSection, type FeaturedMaker } from '@/components/home/MakersSection'
import { OpenRequests, type OpenRequest } from '@/components/home/OpenRequests'
import { MakerCta } from '@/components/home/TrustAndMakerCta'
import { PromotedListings, PromotedShops } from '@/components/ads/Promoted'
import { getBanner, getPromotedListings, getPromotedShops } from '@/lib/ads-public'

const metadata: Metadata = {
  title: { absolute: '3DPrintingBG — Маркетплейс за 3D принтиране в България' },
  description: 'Купувай и продавай 3D принтери, филамент, смола и 3D принтирани изделия от местни продавачи в цяла България. Сравни обяви и пиши директно на магазина.',
  alternates: { canonical: '/' },
}

export const revalidate = 60

export async function generateMetadata({ searchParams }: { searchParams: Promise<RawParams> }): Promise<Metadata> {
  const params = await searchParams
  const notice = params.deactivated !== undefined || params.account_deleted !== undefined
  return notice ? { ...metadata, robots: { index: false, follow: true } } : metadata
}

const FEATURED_COUNT = 8

const getCategories = unstable_cache(async () => {
  const { data, error } = await createAdminClient().from('categories').select('id, name, slug')
    .is('parent_id', null).order('sort_order').limit(6)
  if (error) throw new Error('Unable to load public categories', { cause: error })
  return data ?? []
}, ['home-categories-v2'], { revalidate: 300 })

// A short, curated slice of the catalog (same order as /listings "Препоръчани").
const getFeatured = unstable_cache(async () => {
  const { data, error } = await createAdminClient().from('listings')
    .select('id, title, price, currency, images, city, material, is_featured, promo_rank, promo_until, shop:shops!inner(id, name, city, rating, is_active, created_at, verified_at, top_at, stripe_connect_charges_enabled)')
    .eq('is_active', true).eq('shop.is_active', true).eq('is_request_order', false)
    .order('promo_rank', { ascending: false }).order('created_at', { ascending: false }).order('id')
    .limit(FEATURED_COUNT)
  if (error) throw new Error('Unable to load featured listings', { cause: error })
  return (data ?? []) as unknown as Listing[]
}, ['home-featured-v2'], { revalidate: 60, tags: [LISTINGS_TAG, SHOPS_TAG] })

const getHeroStats = unstable_cache(async () => {
  const admin = createAdminClient()
  const [{ count: shopCount }, { data: cityRows }] = await Promise.all([
    admin.from('shops').select('id', { count: 'exact', head: true }).eq('is_active', true),
    admin.from('shops').select('city').eq('is_active', true).not('city', 'is', null),
  ])
  const cityNames = [...new Set((cityRows ?? []).map(r => r.city?.trim().toLowerCase()).filter((c): c is string => Boolean(c)))]
  return { shopCount: shopCount ?? 0, cityCount: cityNames.length }
}, ['home-stats-v3'], { revalidate: 300, tags: [SHOPS_TAG] })

// Real shops with products and the latest open requests. A failure only hides these sections.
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
  const makers = (withProducts.length >= 3 ? withProducts : ranked).slice(0, 3)

  return { makers, requests: (requests.data ?? []) as unknown as OpenRequest[] }
}, ['home-showcase-v2'], { revalidate: 60, tags: [LISTINGS_TAG, SHOPS_TAG] })

function FeaturedSection({ featured }: { featured: Listing[] }) {
  if (!featured.length) return null
  return (
    <section aria-labelledby="featured-title" className="storefront-featured">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 id="featured-title" className="storefront-section-title text-ink">Подбрани предложения</h2>
        <Link prefetch={false} href="/listings" className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-gold hover:text-gold-hover">Виж всички <ArrowRight size={17} aria-hidden="true" /></Link>
      </div>
      <CatalogListImpression list="marketplace" ids={featured.map(listing => listing.id)} />
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        {featured.map((listing, index) => (
          <li key={listing.id}><ListingCard listing={listing} list="marketplace" index={index} /></li>
        ))}
      </ul>
    </section>
  )
}

export default async function HomePage({ searchParams }: { searchParams: Promise<RawParams> }) {
  const params = await searchParams
  // The catalog moved to /listings. Old catalog addresses (/?page=2, /?q=…, /?category=…, /?tab=stores)
  // redirect permanently to the same view there, so existing links and search signals carry over.
  if (params.tab !== undefined && params.tab !== 'listings' && params.tab !== 'stores') notFound()
  if (hasMalformedLegacyCategory(params)) notFound()
  const legacy = legacyHomeCatalogTarget(params)
  if (legacy) permanentRedirect(legacy)

  // Resolve public sections in parallel so their content is available without
  // JavaScript and the page does not shift when a section arrives.
  const [categories, featured, promotedListings, leftAd, rightAd, showcase, stats, promotedShops] = await Promise.all([
    getCategories(), getFeatured(), getPromotedListings('home_listings', 4),
    getBanner('home_left'), getBanner('home_right'),
    getShowcase(), getHeroStats(), getPromotedShops('home_shops', 3),
  ])

  return (
    <HomeAdFrame left={leftAd} right={rightAd}>
    <div className="storefront px-3 sm:px-5 lg:px-7">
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

      <HomeHero categories={categories} />
      {promotedListings.length > 0 && <div className="mt-6"><PromotedListings items={promotedListings} /></div>}
      <FeaturedSection featured={featured} />

      <HowItWorks compact />
      <OpenRequests requests={showcase.requests} tone="subtle" />
      <PromotedShops items={promotedShops} />
      <MakersSection makers={showcase.makers} shopCount={stats.shopCount} cityCount={stats.cityCount} cities={[]} tone="white" />
      <MakerCta />
    </div>
    </HomeAdFrame>
  )
}
