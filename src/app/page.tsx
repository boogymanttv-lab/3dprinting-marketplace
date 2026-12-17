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
import type { Listing, Category } from '@/types'
import { Container, Section, SectionHeader } from '@/components/ui/Layout'
import { ButtonLink } from '@/components/ui/Button'
import { HomeHero } from '@/components/home/HomeHero'
import { HowItWorks } from '@/components/home/HowItWorks'
import { CategoryGrid } from '@/components/home/CategoryGrid'
import { MakersSection, type FeaturedMaker } from '@/components/home/MakersSection'
import { OpenRequests, type OpenRequest } from '@/components/home/OpenRequests'
import { MakerCta } from '@/components/home/TrustAndMakerCta'
import { PromotedListings, PromotedShops } from '@/components/ads/Promoted'
import { getPromotedListings, getPromotedShops } from '@/lib/ads-public'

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
  const { data, error } = await createAdminClient().from('categories').select('*').order('sort_order')
  if (error) throw new Error('Unable to load public categories', { cause: error })
  return data ?? []
}, ['home-categories'], { revalidate: 300 })

// A short, curated slice of the catalog (same order as /listings "Препоръчани").
const getFeatured = unstable_cache(async () => {
  const { data, error } = await createAdminClient().from('listings')
    .select('*, shop:shops!inner(id, name, city, rating, is_active, created_at, verified_at, top_at, stripe_connect_charges_enabled), category:categories(id, name, slug)')
    .eq('is_active', true).eq('shop.is_active', true).eq('is_request_order', false)
    .order('promo_rank', { ascending: false }).order('created_at', { ascending: false }).order('id')
    .limit(FEATURED_COUNT)
  if (error) throw new Error('Unable to load featured listings', { cause: error })
  return (data ?? []) as unknown as Listing[]
}, ['home-featured'], { revalidate: 60, tags: [LISTINGS_TAG, SHOPS_TAG] })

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

export default async function HomePage({ searchParams }: { searchParams: Promise<RawParams> }) {
  const params = await searchParams
  // The catalog moved to /listings. Old catalog addresses (/?page=2, /?q=…, /?category=…, /?tab=stores)
  // redirect permanently to the same view there, so existing links and search signals carry over.
  if (params.tab !== undefined && params.tab !== 'listings' && params.tab !== 'stores') notFound()
  if (hasMalformedLegacyCategory(params)) notFound()
  const legacy = legacyHomeCatalogTarget(params)
  if (legacy) permanentRedirect(legacy)

  const [categories, featured, stats, showcase, promotedListings, promotedShops] = await Promise.all([
    getCategories(), getFeatured(), getHeroStats(), getShowcase(), getPromotedListings('home_listings', 4), getPromotedShops('home_shops', 3),
  ])
  const parents = categories.filter(c => !c.parent_id) as Category[]
  const subcategories = categories.filter(c => c.parent_id) as Category[]

  return (
    <HomeAdFrame>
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

      <HomeHero categories={parents.slice(0, 6)} shopCount={stats.shopCount} cityCount={stats.cityCount} />
      <CategoryGrid parents={parents} subcategories={subcategories} limit={6} />

      {featured.length > 0 && (
        <Section tone="subtle" aria-labelledby="featured-title" className="border-y border-line">
          <Container>
            <SectionHeader
              id="featured-title"
              eyebrow="Готови изделия"
              title="Подбрано от каталога"
              description="Изделия, принтери и материали, които можеш да поръчаш веднага."
              action={
                <ButtonLink href="/listings" variant="secondary" trailing={<ArrowRight size={16} aria-hidden="true" />}>
                  Виж всички изделия
                </ButtonLink>
              }
            />
            <PromotedListings items={promotedListings} />
            <CatalogListImpression list="marketplace" ids={featured.map(listing => listing.id)} />
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
              {featured.map((listing, index) => (
                <li key={listing.id}><ListingCard listing={listing} list="marketplace" index={index} /></li>
              ))}
            </ul>
          </Container>
        </Section>
      )}

      <HowItWorks compact />
      <OpenRequests requests={showcase.requests} tone="subtle" />
      <PromotedShops items={promotedShops} />
      <MakersSection makers={showcase.makers} shopCount={stats.shopCount} cityCount={stats.cityCount} cities={[]} tone="white" />
      <MakerCta />
    </div>
    </HomeAdFrame>
  )
}
