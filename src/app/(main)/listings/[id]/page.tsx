import { cache } from 'react'
import { livePilotAllows } from '@/lib/billing/policy'
import { findCityByName } from '@/lib/cities'
import { isPublicId, metaDescription } from '@/lib/seo'
import { createAdminClient } from '@/lib/supabase/admin'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { formatPrice, formatRelativeTime } from '@/lib/utils'
import { OrderForm } from './OrderForm'
import { ReviewsList } from './ReviewsList'
import { MATERIAL_LABELS, type Listing } from '@/types'
import { MapPin, Eye, Star } from 'lucide-react'
import { ImageGallery, ShareButton, PhoneReveal } from './ListingActions'
import { ListingCard } from '@/components/listings/ListingCard'
import { CatalogItemImpression, CatalogListImpression } from '@/components/analytics/CatalogAnalytics'
import { RecordRecentlyViewed } from '@/components/listings/RecordRecentlyViewed'
import { VerifiedSellerBadge } from '@/components/shops/VerifiedSellerBadge'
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
  const description = (listing.description?.trim() ? metaDescription(listing.description) : undefined)
    ?? `${listing.title} — ${priceLabel}${listing.city ? ` в ${listing.city}` : ''}. Купи от ${shop?.name ?? 'магазин'} в 3DPrintingBG.`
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
          .select('*, shop:shops!inner(id, name, city, rating, is_active), category:categories(id, name, slug)')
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
    <div className="max-w-5xl mx-auto px-4 py-8">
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
      {/* Breadcrumb */}
      <nav className="flex items-center gap-2 text-xs mb-6" style={{ color: 'var(--muted)' }}>
        <Link href="/" className="hover:text-white transition-colors">Начало</Link>
        <span>›</span>
        {categoryParent && (
          <>
            <Link href={`/category/${categoryParent.slug}`} className="hover:text-white transition-colors">
              {categoryParent.name}
            </Link>
            <span>›</span>
          </>
        )}
        {l.category && (
          <Link
            href={categoryParent ? `/category/${categoryParent.slug}?sub=${l.category.slug}` : `/category/${l.category.slug}`}
            className="hover:text-white transition-colors"
          >
            {l.category.name}
          </Link>
        )}
        <span>›</span>
        <span className="truncate max-w-[200px]">{l.title}</span>
      </nav>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-7">
        {/* LEFT — Images + Info */}
        <div className="space-y-5">
          {/* Gallery */}
          <ImageGallery images={l.images ?? []} title={l.title} />

          {/* Description */}
          <div className="rounded-2xl border p-5" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
            <h2 className="text-sm font-bold mb-3" style={{ color: 'var(--muted)' }}>ОПИСАНИЕ</h2>
            <p className="text-sm leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--muted)' }}>
              {l.description ?? 'Без описание.'}
            </p>
            {l.tags && l.tags.length > 0 && (
              <div className="flex flex-wrap gap-2 mt-4">
                {l.tags.map(tag => (
                  <span key={tag} className="text-xs px-2.5 py-1 rounded-lg"
                    style={{ background: 'var(--bg3)', border: '1px solid var(--border)', color: 'var(--muted)' }}>
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Reviews */}
          <ReviewsList reviews={reviews ?? []} />
        </div>

        {/* RIGHT — Order + Seller */}
        <div className="space-y-4">
          {/* Main Card */}
          <div className="rounded-2xl border p-5" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
            {l.category && (
              <p className="text-xs uppercase tracking-wider mb-1.5" style={{ color: 'var(--muted)' }}>
                {l.category.name}
              </p>
            )}
            <h1 className="text-xl font-black mb-3 leading-snug">{l.title}</h1>

            <div className="flex items-baseline gap-2 mb-1">
              <span className="text-3xl font-black" style={{ color: 'var(--text)' }}>
                {formatPrice(l.price, l.currency)}
              </span>
              <span className="text-xs" style={{ color: 'var(--muted)' }}>вкл. ДДС</span>
            </div>

            <div className="flex items-center gap-3 mb-5 text-xs" style={{ color: 'var(--muted)' }}>
              {l.city && (
                <span className="flex items-center gap-1">
                  <MapPin size={11} />
                  {city ? <Link href={`/grad/${city.slug}`} className="hover:underline">{l.city}</Link> : l.city}
                </span>
              )}
              <span className="flex items-center gap-1"><Eye size={11} />{l.view_count} прегледа</span>
              <span>{formatRelativeTime(l.created_at)}</span>
            </div>

            {l.material && (
              <span className="inline-block text-xs font-bold px-2.5 py-1 rounded-lg mb-4"
                style={{ background: 'rgba(255,255,255,0.08)', color: '#cfcfcf' }}>
                {MATERIAL_LABELS[l.material]}
              </span>
            )}

            <OrderForm
              listing={l as Listing}
              shopHasInvoice={!!l.shop?.eik}
              cardEnabled={process.env.STRIPE_MODE === 'live'
                ? !!l.shop?.stripe_live_connect_charges_enabled && livePilotAllows(process.env, 'CARD', l.shop.id)
                : process.env.STRIPE_MODE === 'sandbox' && !!l.shop?.stripe_connect_charges_enabled}
              shopName={l.shop?.name ?? ''}
            />

            {/* Share */}
            <ShareButton url={shareUrl} />
          </div>

          {/* Seller Card */}
          <div className="rounded-2xl border p-5" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-xl flex items-center justify-center text-xl flex-shrink-0 overflow-hidden relative"
                style={{ background: l.shop.logo_url ? 'var(--bg3)' : 'linear-gradient(135deg, #6366f1, #8b5cf6)' }}>
                {l.shop.logo_url
                  ? <Image src={l.shop.logo_url} alt={`${l.shop.name} лого`} fill sizes="48px" className="object-cover" />
                  : null
                }
              </div>
              <div>
                <p className="font-bold flex items-center gap-2 flex-wrap">
                  {l.shop.name}
                  {l.shop.stripe_connect_charges_enabled && <VerifiedSellerBadge />}
                </p>
                <p className="text-xs flex items-center gap-1" style={{ color: 'var(--muted)' }}>
                  {l.shop.rating > 0 && (
                    <><Star size={11} className="fill-amber-400 text-amber-400" />
                    {l.shop.rating.toFixed(1)} · </>
                  )}
                  {l.shop.review_count} ревюта
                  {l.shop.city && <> · {l.shop.city}</>}
                </p>
              </div>
            </div>

            <div className="flex gap-2">
              <Link href={`/messages?shop=${l.shop.id}&listing=${l.id}`}
                className="flex-1 py-2.5 rounded-lg text-sm font-semibold text-center"
                style={{ background: 'transparent', border: '1.5px solid var(--accent)', color: 'var(--accent)' }}>
                Съобщение
              </Link>
              {l.shop.phone && <PhoneReveal phone={l.shop.phone} />}
            </div>

            <Link href={`/stores/${l.shop.slug}`}
              className="block text-center text-xs mt-3 transition-colors hover:opacity-80"
              style={{ color: 'var(--muted)' }}>
              Виж целия магазин →
            </Link>

            <a
              href={`mailto:wellecfx@gmail.com?subject=${encodeURIComponent(`Сигнал за обява: ${l.title}`)}&body=${encodeURIComponent(`Обява: ${l.title}\nМагазин: ${l.shop.name}\nЛинк: ${shareUrl}\n\nОпиши проблема тук:\n`)}`}
              className="flex items-center justify-center gap-1.5 text-xs mt-3 py-2 rounded-lg transition-colors hover:opacity-80"
              style={{ color: 'var(--muted)', border: '1px solid var(--border)' }}
            >
              Докладвай обявата
            </a>
          </div>
        </div>
      </div>

      {/* Similar listings */}
      {similarListings.length > 0 && (
        <div className="mt-12">
          <h2 className="text-lg font-bold mb-4">Подобни обяви</h2>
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
