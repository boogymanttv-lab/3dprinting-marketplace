import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { ListingCard } from '@/components/listings/ListingCard'
import { CatalogListImpression } from '@/components/analytics/CatalogAnalytics'
import { BULGARIAN_CITIES, cityLocation, findCityBySlug } from '@/lib/cities'
import type { Listing } from '@/types'
import type { Metadata } from 'next'
import { MATERIAL_LABELS, type MaterialType } from '@/types'

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.3dprintingbg.com'

async function cityHasContent(cityName: string): Promise<boolean> {
  const admin = createAdminClient()
  const [{ count: shopCount, error: shopError }, { count: listingCount, error: listingError }] = await Promise.all([
    admin.from('shops').select('id', { count: 'exact', head: true }).eq('is_active', true).ilike('city', `%${cityName}%`),
    admin.from('listings').select('id, shop:shops!inner(id)', { count: 'exact', head: true }).eq('is_active', true).eq('shop.is_active', true).eq('is_request_order', false).ilike('city', `%${cityName}%`),
  ])
  if (shopError || listingError) throw new Error('Unable to check city inventory', { cause: shopError ?? listingError })
  return (shopCount ?? 0) > 0 || (listingCount ?? 0) > 0
}

export async function generateStaticParams() {
  const results = await Promise.all(
    BULGARIAN_CITIES.map(async city => ({ city, has: await cityHasContent(city.name) }))
  )
  return results.filter(r => r.has).map(r => ({ slug: r.city.slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const city = findCityBySlug(slug)
  if (!city) return { title: 'Градът не е намерен', robots: { index: false, follow: false } }

  const title = `3D печат ${cityLocation(city.name)} — продавачи и обяви`
  const description = `Намери 3D принтери, филамент и 3D принтирани продукти от продавачи ${cityLocation(city.name)}. Разгледай магазини, обяви и услуги за 3D печат директно в твоя град.`

  return {
    title,
    description,
    alternates: { canonical: `${SITE_URL}/grad/${slug}` },
    openGraph: {
      title,
      description,
      url: `${SITE_URL}/grad/${slug}`,
      type: 'website',
      images: [{ url: '/og-image.png?v=1', width: 1200, height: 630, alt: '3DPrintingBG' }],
    },
    twitter: { card: 'summary_large_image', title, description, images: ['/og-image.png?v=1'] },
  }
}

export const revalidate = 300

export default async function CityPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const city = findCityBySlug(slug)
  if (!city) notFound()

  const supabase = await createClient()

  const [{ data: listings, error: listingError }, { data: shops, error: shopError }] = await Promise.all([
    supabase
      .from('listings')
      .select('*, shop:shops!inner(id, name, city, rating, is_active), category:categories(id, name, slug)')
      .eq('is_active', true)
      .eq('shop.is_active', true)
      .eq('is_request_order', false)
      .ilike('city', `%${city.name}%`)
      .order('promo_rank', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(48),
    supabase
      .from('shops_public')
      .select('id, slug, name, description, logo_url, banner_url, city, phone, website, company_name, eik, rating, review_count, total_sales, is_active, created_at, verified_at, top_at, stripe_connect_charges_enabled, seller_type, declared_trader')
      .eq('is_active', true)
      .ilike('city', `%${city.name}%`)
      .order('rating', { ascending: false })
      .limit(24),
  ])

  if (listingError || shopError) throw new Error('Unable to load public city inventory', { cause: listingError ?? shopError })
  if ((!listings || listings.length === 0) && (!shops || shops.length === 0)) notFound()

  const materials = (Object.keys(MATERIAL_LABELS) as MaterialType[])
    .filter(material => (listings ?? []).some(listing => listing.material === material))

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `3D печат ${cityLocation(city.name)} — 3DPrintingBG`,
    url: `${SITE_URL}/grad/${slug}`,
    mainEntity: {
      '@type': 'ItemList',
      itemListElement: (listings ?? []).slice(0, 20).map((l, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        url: `${SITE_URL}/listings/${l.id}`,
        name: l.title,
      })),
    },
  }

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Начало', item: SITE_URL },
      { '@type': 'ListItem', position: 2, name: `3D печат ${cityLocation(city.name)}`, item: `${SITE_URL}/grad/${slug}` },
    ],
  }

  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd).replace(/</g, '\\u003c') }} />

      <section className="border-b border-line bg-subtle px-4 py-10 md:py-14">
        <div className="mx-auto max-w-5xl">
          <nav aria-label="Навигация" className="mb-4 text-[13px] text-muted"><Link href="/" className="hover:text-ink">Начало</Link> / <span className="text-ink">{city.name}</span></nav>
          <h1 className="text-[32px] leading-tight font-semibold tracking-[-0.02em] text-ink md:text-4xl">3D печат {cityLocation(city.name)}</h1>
          <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted">
            Намери 3D принтери, филамент, готови 3D принтирани продукти и услуги по поръчка от продавачи {cityLocation(city.name)}.
            Всички магазини и обяви тук са от независими продавачи и малки бизнеси, свързани директно с купувачите — без посредници.
          </p>
          <p className="mt-3 text-sm">
            <Link href="/category/uslugi" className="font-medium text-ink underline underline-offset-4">Услуги за 3D печат</Link>
            {' · '}
            <Link href="/requests" className="font-medium text-ink underline underline-offset-4">Индивидуални заявки</Link>
            {' · '}
            <Link href="/requests/new" className="font-medium text-ink underline underline-offset-4">Заяви изработка</Link>
          </p>
          {materials.length > 0 && <p className="mt-3 text-sm text-muted">
            Материали в показаните обяви: {materials.map((material, index) => <span key={material}>
              {index > 0 && ', '}{MATERIAL_LABELS[material]}
            </span>)}
          </p>}
        </div>
      </section>

      <div className="mx-auto max-w-7xl space-y-12 px-4 py-8">
        {shops && shops.length > 0 && (
          <section>
            <h2 className="mb-4 text-xl font-semibold text-ink">Магазини {cityLocation(city.name)}</h2>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {shops.map(shop => (
                <li key={shop.id}>
                  <Link href={`/stores/${shop.slug}`} className="flex h-full flex-col rounded-xl border border-line bg-white p-5 transition-colors hover:border-line-strong">
                    <span className="relative mb-3 block size-12 shrink-0 overflow-hidden rounded-lg bg-subtle">
                      {shop.logo_url && <Image src={shop.logo_url} alt={`${shop.name} лого`} fill sizes="48px" className="object-cover" />}
                    </span>
                    <h3 className="text-base font-medium text-ink">{shop.name}</h3>
                    <p className="mt-1 mb-3 line-clamp-2 text-sm text-muted">{shop.description ?? 'Без описание'}</p>
                    <dl className="mt-auto flex gap-6 text-sm">
                      <div><dt className="text-xs text-muted">Продажби</dt><dd className="font-semibold text-ink tabular-nums">{shop.total_sales}</dd></div>
                      <div><dt className="text-xs text-muted">Рейтинг</dt><dd className="font-semibold text-ink tabular-nums">{shop.rating > 0 ? shop.rating.toFixed(1) : '—'}</dd></div>
                    </dl>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {listings && listings.length > 0 && (
          <section>
            <h2 className="mb-4 text-xl font-semibold text-ink">Обяви {cityLocation(city.name)}</h2>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              <CatalogListImpression list="city" ids={listings.map(l => l.id)} />
              {listings.map((l, index) => <ListingCard key={l.id} listing={l as Listing} list="city" index={index} />)}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
