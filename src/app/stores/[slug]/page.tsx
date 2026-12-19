import { SUPPORT_EMAIL } from '@/lib/support'
import { findCityByName } from '@/lib/cities'
import { metaDescription } from '@/lib/seo'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { ListingCard } from '@/components/listings/ListingCard'
import { CatalogListImpression } from '@/components/analytics/CatalogAnalytics'
import { formatDate } from '@/lib/utils'
import type { Listing } from '@/types'
import Image from 'next/image'
import { MapPin, Star, Package, ShoppingBag, ExternalLink, CalendarDays, FileText, Flag, PencilRuler, Store } from 'lucide-react'
import { ShareButton, PhoneReveal } from './StoreActions'
import { FollowShop } from '@/components/growth/GrowthActions'
import { ShopView } from '@/components/growth/ShopView'
import { ReferralVisit } from '@/components/referrals/ReferralActions'
import { REFERRAL_CODE } from '@/lib/referrals'
import { ShopBadges } from '@/components/shops/ShopBadge'
import { SellerBadge } from '@/components/seller/SellerBadge'
import { Container } from '@/components/ui/Layout'
import { ShopCapabilitiesCard } from '@/components/manufacturing/ShopCapabilitiesCard'
import { ButtonLink } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/States'
import type { Metadata } from 'next'

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.3dprintingbg.com'

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const supabase = await createClient()

  const { data: shop, error } = await supabase
    .from('shops_public')
    .select('name, description, city, logo_url, banner_url')
    .eq('slug', slug)
    .eq('is_active', true)
    .maybeSingle()

  if (error) throw error
  if (!shop) return { title: 'Магазинът не е намерен', robots: { index: false, follow: false } }

  const title = shop.name
  const description = shop.description?.trim() ? metaDescription(shop.description) : `${shop.name}${shop.city ? ` — ${shop.city}` : ''}. Разгледай обявите на магазина в 3DPrintingBG.`
  const image = shop.banner_url ?? shop.logo_url

  return {
    title,
    description,
    alternates: { canonical: `${SITE_URL}/stores/${slug}` },
    openGraph: {
      title,
      description,
      url: `${SITE_URL}/stores/${slug}`,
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

export default async function StorePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ ref?: string }> }) {
  const { slug } = await params
  const ref = (await searchParams).ref
  const supabase = await createClient()

  const { data: shop, error } = await supabase
    .from('shops_public')
    .select('id, slug, name, description, logo_url, banner_url, city, phone, website, company_name, eik, rating, review_count, total_sales, is_active, created_at, verified_at, top_at, stripe_connect_charges_enabled, seller_type, declared_trader')
    .eq('slug', slug)
    .eq('is_active', true)
    .maybeSingle()

  if (error) throw error
  if (!shop) notFound()

  // owner_id is private: the member-since date is resolved server-side
  const { data: ownerRow } = await createAdminClient().from('shops').select('owner:profiles(created_at)').eq('id', shop.id).maybeSingle()
  const owner = (Array.isArray(ownerRow?.owner) ? ownerRow?.owner[0] : ownerRow?.owner) as { created_at?: string } | null | undefined

  const city = findCityByName(shop.city)
  const [{ data: listings, error: listingError }, { data: reviews }, { data: ratings }] = await Promise.all([
    supabase
      .from('listings')
      .select('*, shop:shops(id, name, city, rating, created_at, verified_at, top_at, stripe_connect_charges_enabled), category:categories(id, name, slug)')
      .eq('shop_id', shop.id)
      .eq('is_active', true)
      .eq('is_request_order', false)
      .order('promo_rank', { ascending: false })
      .order('created_at', { ascending: false }),
    supabase
      .from('reviews')
      .select('*, reviewer:profiles(full_name)')
      .eq('shop_id', shop.id)
      .order('created_at', { ascending: false })
      .limit(6),
    supabase.from('reviews').select('rating').eq('shop_id', shop.id),
  ])

  if (listingError) throw listingError

  const shareUrl = `${SITE_URL}/stores/${slug}`
  const items = (listings ?? []) as Listing[]

  // Categories the shop really has listings in, for a quick overview.
  const categoryCounts = new Map<string, { name: string; slug: string; count: number }>()
  for (const listing of items) {
    const category = listing.category as { name: string; slug: string } | null | undefined
    if (!category) continue
    const entry = categoryCounts.get(category.slug) ?? { name: category.name, slug: category.slug, count: 0 }
    entry.count += 1
    categoryCounts.set(category.slug, entry)
  }
  const ratingRows = (ratings ?? []) as Array<{ rating: number }>
  const distribution = [5, 4, 3, 2, 1].map(stars => ({ stars, count: ratingRows.filter(r => r.rating === stars).length }))

  const storeJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Store',
    name: shop.name,
    description: shop.description ?? undefined,
    url: shareUrl,
    image: shop.logo_url ?? shop.banner_url ?? undefined,
    telephone: shop.phone ?? undefined,
    address: shop.city ? { '@type': 'PostalAddress', addressLocality: shop.city, addressCountry: 'BG' } : undefined,
    ...(shop.review_count > 0 ? {
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: shop.rating,
        reviewCount: shop.review_count,
      },
    } : {}),
  }

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Начало', item: SITE_URL },
      { '@type': 'ListItem', position: 2, name: 'Магазини', item: `${SITE_URL}/stores` },
      { '@type': 'ListItem', position: 3, name: shop.name, item: shareUrl },
    ],
  }

  return (
    <div className="bg-white">
      {ref && REFERRAL_CODE.test(ref) && <div className="mx-auto max-w-6xl px-4 py-2 text-sm text-muted">
        <ReferralVisit code={ref} shop={slug} />
        <Link className="underline" href={'/register?ref=' + ref}>Регистрирай се с поканата</Link>
      </div>}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(storeJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }} />

      {/* Identity */}
      <header className="border-b border-line">
        {shop.banner_url && (
          <div className="relative h-36 bg-sand md:h-56">
            <Image src={shop.banner_url} alt="" fill priority sizes="100vw" className="object-cover" />
          </div>
        )}
        <Container className={shop.banner_url ? 'pb-8' : 'py-8 md:py-10'}>
          <nav aria-label="Навигация" className={shop.banner_url ? 'pt-5' : ''}>
            <ol className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
              <li><Link href="/" className="hover:text-ink">Начало</Link></li>
              <li aria-hidden="true">/</li>
              <li><Link href="/stores" className="hover:text-ink">Магазини</Link></li>
              <li aria-hidden="true">/</li>
              <li aria-current="page" className="max-w-[220px] truncate text-ink">{shop.name}</li>
            </ol>
          </nav>

          <div className="mt-6 flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
            <div className="flex min-w-0 gap-5">
              <span className="relative flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line bg-sand text-ink md:size-24">
                {shop.logo_url
                  ? <Image src={shop.logo_url} alt={`${shop.name} лого`} fill sizes="96px" className="object-cover" />
                  : <span className="text-2xl font-semibold" aria-hidden="true">{shop.name.slice(0, 1).toUpperCase()}</span>}
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl leading-tight font-semibold tracking-[-0.02em] text-ink md:text-[32px]">{shop.name}</h1>
                  <ShopBadges shop={shop} />
                  <SellerBadge type={shop.seller_type} />
                </div>
                <ul className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted">
                  {shop.city && (
                    <li className="flex items-center gap-1.5">
                      <MapPin size={15} aria-hidden="true" />
                      {city ? <Link href={`/grad/${city.slug}`} className="hover:text-ink hover:underline">{shop.city}</Link> : shop.city}
                    </li>
                  )}
                  <li className="flex items-center gap-1.5">
                    <Star size={15} aria-hidden="true" className={shop.review_count > 0 ? 'fill-gold text-gold' : ''} />
                    {shop.review_count > 0 ? <><span className="font-medium text-ink">{Number(shop.rating).toFixed(1)}</span> · {shop.review_count} {shop.review_count === 1 ? 'отзив' : 'отзива'}</> : 'Още няма отзиви'}
                  </li>
                  <li className="flex items-center gap-1.5"><Package size={15} aria-hidden="true" /> {items.length} {items.length === 1 ? 'обява' : 'обяви'}</li>
                  {shop.total_sales > 0 && <li className="flex items-center gap-1.5"><ShoppingBag size={15} aria-hidden="true" /> {shop.total_sales} продажби</li>}
                </ul>
                {shop.description && <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-muted">{shop.description}</p>}
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2 md:justify-end">
              {shop.website && (
                <a href={shop.website} target="_blank" rel="noopener noreferrer nofollow"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:border-ink">
                  <ExternalLink size={14} aria-hidden="true" /> Уебсайт
                </a>
              )}
              <ShopView id={shop.id} />
              <ShareButton url={shareUrl} />
              <FollowShop id={shop.id} />
            </div>
          </div>
        </Container>
      </header>

      <Container className="grid gap-8 py-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <nav aria-label="Раздели на магазина" className="flex flex-wrap gap-2 border-b border-line pb-4 lg:col-span-2">
          {[['store-products', 'Продукти'], ['store-reviews', 'Отзиви'], ['store-about', 'За магазина']].map(([id, label]) => (
            <a key={id} href={'#' + id} className="inline-flex min-h-11 items-center rounded-md border-b-2 border-transparent px-3 text-sm font-semibold text-muted hover:border-gold hover:text-gold">{label}</a>
          ))}
        </nav>
        <section aria-labelledby="store-products">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="store-products" className="text-xl font-semibold text-ink">Продукти</h2>
              <p className="mt-1 text-sm text-muted">{items.length} активни {items.length === 1 ? 'обява' : 'обяви'}</p>
            </div>
            {categoryCounts.size > 1 && (
              <ul className="flex flex-wrap gap-2" aria-label="Категории в магазина">
                {[...categoryCounts.values()].map(category => (
                  <li key={category.slug}>
                    <Link href={`/category/${category.slug}`} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-sm text-ink hover:border-ink/40">
                      {category.name} <span className="text-xs text-muted">{category.count}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {items.length > 0 ? (
            <>
              <CatalogListImpression list="store" ids={items.map(l => l.id)} />
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
                {items.map((listing, index) => (
                  <li key={listing.id}><ListingCard listing={listing} list="store" index={index} /></li>
                ))}
              </ul>
            </>
          ) : (
            <EmptyState
              icon={<Store size={20} aria-hidden="true" />}
              title="Магазинът няма активни обяви"
              description="Можеш да публикуваш заявка за изработка — производителите, включително този магазин, могат да ти изпратят оферта."
              action={<ButtonLink href="/requests/new" variant="secondary">Публикувай заявка</ButtonLink>}
            />
          )}

          <section aria-labelledby="store-reviews" className="mt-8 border-t border-line pt-6">
            <h2 id="store-reviews" className="mb-5 text-xl font-semibold text-ink">Отзиви</h2>
            {reviews && reviews.length > 0 ? (
              <div className="grid gap-6 md:grid-cols-[220px_1fr]">
                <div className="rounded-lg border border-line bg-white p-5">
                  <p className="text-[40px] leading-none font-semibold text-ink">{Number(shop.rating).toFixed(1)}</p>
                  <p className="mt-1 text-sm text-muted">от {ratingRows.length} {ratingRows.length === 1 ? 'отзив' : 'отзива'}</p>
                  <ul className="mt-4 space-y-1.5">
                    {distribution.map(row => (
                      <li key={row.stars} className="flex items-center gap-2 text-xs text-muted">
                        <span className="w-3 tabular-nums">{row.stars}</span>
                        <Star size={11} aria-hidden="true" className="fill-gold text-gold" />
                        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-sand">
                          <span className="block h-full rounded-full bg-gold" style={{ width: `${ratingRows.length ? (row.count / ratingRows.length) * 100 : 0}%` }} />
                        </span>
                        <span className="w-5 text-right tabular-nums">{row.count}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <ul className="divide-y divide-line rounded-xl border border-line">
                  {reviews.map(review => (
                    <li key={review.id} className="p-5">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-sm font-medium text-ink">{review.reviewer?.full_name ?? 'Купувач'}</span>
                        <span className="flex items-center gap-0.5" aria-label={`${review.rating} от 5`}>
                          {[1, 2, 3, 4, 5].map(star => (
                            <Star key={star} size={13} aria-hidden="true" className={star <= review.rating ? 'fill-gold text-gold' : 'text-line-strong'} />
                          ))}
                        </span>
                      </div>
                      {review.comment && <p className="mt-2 text-sm leading-relaxed text-muted">{review.comment}</p>}
                      <p className="mt-2 text-xs text-muted">{formatDate(review.created_at)}</p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="rounded-xl border border-line px-5 py-6 text-sm text-muted">Магазинът още няма отзиви. Отзиви могат да оставят само купувачи със завършена поръчка.</p>
            )}
          </section>
        </section>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <section aria-labelledby="store-about" className="rounded-lg border border-line bg-white p-5">
            <h2 id="store-about" className="text-sm font-medium text-ink">За магазина</h2>
            <dl className="mt-3 space-y-3 text-sm">
              {owner?.created_at && (
                <div className="flex items-start gap-2.5">
                  <CalendarDays size={15} aria-hidden="true" className="mt-0.5 text-muted" />
                  <div><dt className="sr-only">В платформата от</dt><dd className="text-ink">В платформата от {formatDate(owner.created_at)}</dd></div>
                </div>
              )}
              {shop.city && (
                <div className="flex items-start gap-2.5">
                  <MapPin size={15} aria-hidden="true" className="mt-0.5 text-muted" />
                  <div><dt className="sr-only">Град</dt><dd className="text-ink">{shop.city}</dd></div>
                </div>
              )}
              {shop.eik && (
                <div className="flex items-start gap-2.5">
                  <FileText size={15} aria-hidden="true" className="mt-0.5 text-muted" />
                  <div><dt className="sr-only">Фактури</dt><dd className="text-ink">Издава фактури · {shop.company_name ?? shop.name}</dd></div>
                </div>
              )}
            </dl>
            {shop.phone && <div className="mt-4"><PhoneReveal phone={shop.phone} /></div>}
          </section>

          <ShopCapabilitiesCard shopId={shop.id} />

          <section aria-labelledby="store-custom" className="rounded-xl border border-line bg-subtle p-5">
            <h2 id="store-custom" className="flex items-center gap-2 text-sm font-medium text-ink"><PencilRuler size={15} aria-hidden="true" /> Нужно ти е нещо по поръчка?</h2>
            <p className="mt-2 text-sm text-muted">Опиши го в заявка — производителите в платформата ще ти изпратят оферти с цена и срок.</p>
            <ButtonLink href="/requests/new" variant="secondary" size="sm" className="mt-4 w-full">Публикувай заявка</ButtonLink>
          </section>

          <a
            href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`Сигнал за магазин: ${shop.name}`)}&body=${encodeURIComponent(`Магазин: ${shop.name}\nЛинк: ${shareUrl}\n\nОпиши проблема тук:\n`)}`}
            className="flex items-center justify-center gap-1.5 rounded-lg py-2.5 text-xs text-muted transition-colors hover:bg-subtle hover:text-ink"
          >
            <Flag size={13} aria-hidden="true" /> Докладвай магазина
          </a>
        </aside>
      </Container>
    </div>
  )
}
