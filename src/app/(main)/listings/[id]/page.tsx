import { SUPPORT_EMAIL } from '@/lib/support'
import { cache } from 'react'
import { GuideLinks } from '@/components/growth/GuideLinks'
import { liveShopAllows } from '@/lib/billing/policy'
import { findCityByName } from '@/lib/cities'
import { isPublicId, metaDescription } from '@/lib/seo'
import { createAdminClient } from '@/lib/supabase/admin'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { formatPrice, formatRelativeTime } from '@/lib/utils'
import { OrderForm } from './OrderForm'
import { loadCardEligibility } from '@/lib/foundation/card-eligibility'
import { ReviewsList } from './ReviewsList'
import { MATERIAL_LABELS, CONDITION_LABELS, type Listing } from '@/types'
import { buttonClass } from '@/components/ui/Button'
import { MapPin, Eye, Star } from 'lucide-react'
import { ImageGallery, ShareButton, PhoneReveal } from './ListingActions'
import { ListingCard } from '@/components/listings/ListingCard'
import { CatalogItemImpression, CatalogListImpression } from '@/components/analytics/CatalogAnalytics'
import { RecordRecentlyViewed } from '@/components/listings/RecordRecentlyViewed'
import { FavoriteButton } from '@/components/listings/FavoriteButton'
import { ShopBadges } from '@/components/shops/ShopBadge'
import { SellerStatusNotice } from '@/components/seller/SellerStatusNotice'
import { GpsrInfo } from '@/components/seller/GpsrInfo'
import { PersonalisedNotice, SafetyReport } from '@/components/legal/ListingLegalBlocks'
import type { Metadata } from 'next'

// Публична страница — без cookies, кешира се 60 сек. и се сервира от CDN
export const revalidate = 60

// Нужно, за да може динамичният маршрут да се кешира (ISR): страниците не се
// генерират при build, а при първото отваряне, след което се сервират от кеша.
export async function generateStaticParams() {
  return []
}

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.3dprintingbg.com'

// Една и съща заявка за metadata и за страницата (React cache я изпълнява само веднъж)
const getListing = cache(async (id: string) => {
  if (!isPublicId(id)) return null
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('listings')
    .select(`
      *,
      shop:shops!inner(*, owner:profiles(full_name, avatar_url)),
      category:categories(id, name, slug, parent_id)
    `)
    .eq('id', id)
    .eq('is_active', true)
    .eq('shop.is_active', true)
    .maybeSingle()
  if (error) throw error
  return data
})

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  const listing = await getListing(id)

  if (!listing) return { title: 'Обявата не е намерена', robots: { index: false, follow: false } }

  const shop = Array.isArray(listing.shop) ? listing.shop[0] : listing.shop
  const priceLabel = formatPrice(listing.price, listing.currency)
  const cleanTitle = listing.title.replace(/\s+/g, ' ').trim()
  const shortTitle = cleanTitle.length > 55 ? `${cleanTitle.slice(0, 54).replace(/[\s,.;:—-]+\S*$/, '')}…` : cleanTitle
  const title = `${shortTitle} — ${priceLabel}`
  const detail = listing.description?.trim() ?? ''
  const description = metaDescription(detail.length >= 120 ? detail :
    `${listing.title} — ${priceLabel}${listing.city ? ` в ${listing.city}` : ''}. ${detail} Виж обявата от ${shop?.name ?? 'магазин'} в 3DPrintingBG.`)
  const image = listing.images?.[0]

  return {
    title,
    description,
    alternates: { canonical: `${SITE_URL}/listings/${id}` },
    robots: listing.is_request_order ? { index: false, follow: true } : undefined,
    openGraph: {
      title,
      description,
      url: `${SITE_URL}/listings/${id}`,
      type: 'website',
      images: image ? [{ url: image }] : undefined,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: image ? [image] : undefined,
    },
  }
}

export default async function ListingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const listing = await getListing(id)
  if (!listing) notFound()

  const supabase = createAdminClient()

  // Всичко останало паралелно: родителска категория, ревюта, подобни обяви
  const categoryParentId = (listing.category as { parent_id?: string | null } | null)?.parent_id
  const [parentRes, reviewsRes, similarRes] = await Promise.all([
    categoryParentId
      ? supabase.from('categories').select('name, slug').eq('id', categoryParentId).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase
      .from('reviews')
      .select('*, reviewer:profiles(full_name, avatar_url)')
      .eq('listing_id', id)
      .order('created_at', { ascending: false })
      .limit(10),
    listing.category_id
      ? supabase
          .from('listings')
          .select('*, shop:shops!inner(id, name, city, rating, is_active, created_at, verified_at, top_at, stripe_connect_charges_enabled), category:categories(id, name, slug)')
          .eq('category_id', listing.category_id)
          .eq('is_active', true)
          .eq('shop.is_active', true)
          .eq('is_request_order', false)
          .neq('id', id)
          .order('created_at', { ascending: false })
          .limit(5)
      : Promise.resolve({ data: null }),
  ])
  const categoryParent: { name: string; slug: string } | null = parentRes.data
  const reviews = reviewsRes.data

  const l = listing as Listing & { shop: NonNullable<Listing['shop']> & { phone?: string } }
  const city = l.is_request_order ? undefined : findCityByName(l.city)
  const shareUrl = `${SITE_URL}/listings/${id}`
  // U5: the card button needs Stripe-enabled charges AND an eligible seller (declared type / confirmed status only while the unconfirmed rule is on).
  const cardBase = !!l.shop?.stripe_connect_charges_enabled ||
    (process.env.STRIPE_MODE === 'live' && !!l.shop?.stripe_live_connect_charges_enabled && liveShopAllows(process.env, 'CARD', l.shop.id))
  const cardAllowed = cardBase && (await loadCardEligibility(createAdminClient(), l.shop.id, process.env.STRIPE_MODE === 'live')).eligible

  const similarListings = (similarRes.data ?? []) as Listing[]

  const condition = l.condition ? { new: 'NewCondition', used: 'UsedCondition', refurbished: 'RefurbishedCondition' }[l.condition] : undefined
  const productJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: l.title,
    description: l.description ?? undefined,
    image: l.images && l.images.length > 0 ? l.images : undefined,
    sku: l.id,
    material: l.material ? MATERIAL_LABELS[l.material] : undefined,
    offers: {
      '@type': 'Offer',
      url: shareUrl,
      priceCurrency: l.currency,
      price: l.price,
      availability: l.quantity > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: condition ? `https://schema.org/${condition}` : undefined,
      seller: { '@type': 'Organization', name: l.shop.name },
    },
  }

  const breadcrumbItems = [
    { name: 'Начало', url: SITE_URL },
    ...(categoryParent ? [{ name: categoryParent.name, url: `${SITE_URL}/category/${categoryParent.slug}` }] : []),
    ...(l.category ? [{
      name: l.category.name,
      url: categoryParent
        ? `${SITE_URL}/category/${categoryParent.slug}?sub=${l.category.slug}`
        : `${SITE_URL}/category/${l.category.slug}`,
    }] : []),
    { name: l.title, url: shareUrl },
  ]

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbItems.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: item.url,
    })),
  }

  return (
    <div className="listing-detail mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-10 md:py-8">
      {!l.is_request_order && <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd).replace(/</g, '\\u003c') }}
      />}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <CatalogItemImpression id={l.id} price={l.price} currency={l.currency} />
      <RecordRecentlyViewed
        id={l.id}
        title={l.title}
        price={l.price}
        currency={l.currency}
        image={l.images?.[0] ?? null}
        shopName={l.shop?.name ?? null}
      />
      <nav aria-label="Навигация" className="mb-6 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
        <Link href="/" className="hover:text-ink">Начало</Link>
        <span aria-hidden="true">/</span>
        {categoryParent && (<><Link href={`/category/${categoryParent.slug}`} className="hover:text-ink">{categoryParent.name}</Link><span aria-hidden="true">/</span></>)}
        {l.category && (<><Link href={categoryParent ? `/category/${categoryParent.slug}?sub=${l.category.slug}` : `/category/${l.category.slug}`} className="hover:text-ink">{l.category.name}</Link><span aria-hidden="true">/</span></>)}
        <span className="max-w-[240px] truncate text-ink" aria-current="page">{l.title}</span>
      </nav>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(320px,380px)] lg:gap-8">
        <div className="space-y-10">
          <ImageGallery images={l.images ?? []} title={l.title} />

          <section aria-label="Характеристики на обявата">
            {l.tags && l.tags.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-2">
                {l.tags.map(tag => <li key={tag} className="rounded-md border border-line bg-subtle px-2.5 py-1 text-xs text-muted">{tag}</li>)}
              </ul>
            )}
            <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl border border-line p-5 text-sm sm:grid-cols-3">
              {l.material && <div><dt className="text-muted">Материал</dt><dd className="mt-0.5 font-medium text-ink">{MATERIAL_LABELS[l.material]}</dd></div>}
              {l.condition && <div><dt className="text-muted">Състояние</dt><dd className="mt-0.5 font-medium text-ink">{CONDITION_LABELS[l.condition]}</dd></div>}
              <div><dt className="text-muted">Наличност</dt><dd className="mt-0.5 font-medium text-ink">{l.quantity > 0 ? `${l.quantity} бр.` : 'Няма наличност'}</dd></div>
              {l.city && <div><dt className="text-muted">Град</dt><dd className="mt-0.5 font-medium text-ink">{l.city}</dd></div>}
              <div><dt className="text-muted">Публикувана</dt><dd className="mt-0.5 font-medium text-ink">{formatRelativeTime(l.created_at)}</dd></div>
            </dl>
          </section>

          <section aria-labelledby="listing-details">
            <h2 id="listing-details" className="mb-4 border-b border-line pb-3 text-lg font-semibold text-ink">Описание</h2>
            <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-muted">{l.description ?? 'Без описание.'}</p>
            <div className="mt-4"><GpsrInfo listingId={l.id} /></div>
            <div className="mt-4"><PersonalisedNotice listingId={l.id} /></div>
            <SafetyReport listingId={l.id} />
          </section>

          <ReviewsList reviews={reviews ?? []} />
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <div className="listing-panel rounded-lg border border-line bg-white p-5 sm:p-6">
            {l.category && <p className="eyebrow mb-2">{l.category.name}</p>}
            <p className="eyebrow mb-2">Обява</p>
            <h1 className="text-[24px] leading-snug font-semibold tracking-[-0.01em] text-ink">{l.title}</h1>
            <p className="mt-4 flex items-baseline gap-2">
              <span className="text-[32px] leading-none font-semibold text-ink tabular-nums">{formatPrice(l.price, l.currency)}</span>
            </p>
            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
              {l.city && <span className="inline-flex items-center gap-1"><MapPin size={13} aria-hidden="true" />{city ? <Link href={`/grad/${city.slug}`} className="hover:underline">{l.city}</Link> : l.city}</span>}
              <span className="inline-flex items-center gap-1"><Eye size={13} aria-hidden="true" />{l.view_count} прегледа</span>
            </p>

            <div className="mt-5 space-y-3">
              <SellerStatusNotice shopId={l.shop.id} />
              <OrderForm
                listing={l as Listing}
                shopHasInvoice={!!l.shop?.eik}
                cardEnabled={cardAllowed}
                shopName={l.shop?.name ?? ''}
              />
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4"><FavoriteButton listingId={l.id} variant="labeled" /><ShareButton url={shareUrl} /></div>
          </div>

          <div className="listing-panel rounded-lg border border-line bg-white p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <span className="relative size-12 shrink-0 overflow-hidden rounded-lg bg-subtle">
                {l.shop.logo_url && <Image src={l.shop.logo_url} alt={`${l.shop.name} лого`} fill sizes="48px" className="object-cover" />}
              </span>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-medium text-ink">
                  <Link href={`/stores/${l.shop.slug}`} className="hover:underline">{l.shop.name}</Link>
                  <ShopBadges shop={l.shop} />
                </p>
                <p className="flex items-center gap-1 text-[13px] text-muted">
                  {l.shop.rating > 0 && <><Star size={12} aria-hidden="true" className="fill-gold text-gold" />{l.shop.rating.toFixed(1)} · </>}
                  {l.shop.review_count} {l.shop.review_count === 1 ? 'отзив' : 'отзива'}{l.shop.city && <> · {l.shop.city}</>}
                </p>
              </div>
            </div>
            <div className="mt-4 flex gap-2">
              <Link href={`/messages?shop=${l.shop.id}&listing=${l.id}`} rel="nofollow" className={buttonClass('secondary', 'md', 'flex-1')}>Съобщение</Link>
              {l.shop.phone && <PhoneReveal phone={l.shop.phone} />}
            </div>
            <Link href={`/stores/${l.shop.slug}`} className="mt-3 block text-center text-[13px] font-medium text-muted hover:text-ink">Виж целия магазин →</Link>
            <a
              href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`Сигнал за обява: ${l.title}`)}&body=${encodeURIComponent(`Обява: ${l.title}\nМагазин: ${l.shop.name}\nЛинк: ${shareUrl}\n\nОпиши проблема тук:\n`)}`}
              className="mt-3 block text-center text-xs text-muted hover:text-ink"
            >
              Докладвай обявата
            </a>
          </div>
        </aside>
      </div>

      <GuideLinks material={l.material} />
      {/* Similar listings */}
      {similarListings.length > 0 && (
        <div className="mt-14 border-t border-line pt-10">
          <h2 className="mb-5 text-xl font-semibold text-ink">Подобни обяви</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
            <CatalogListImpression list="similar_listings" ids={similarListings.map(sl => sl.id)} />
            {similarListings.map((sl, index) => (
              <ListingCard key={sl.id} listing={sl} list="similar_listings" index={index} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
