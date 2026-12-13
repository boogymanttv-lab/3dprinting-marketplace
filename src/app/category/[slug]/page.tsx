import { cache } from 'react'
import { catalogHref, categoryScope, metaDescription } from '@/lib/seo'
import { getCategoryCopy, getSubcategoryCopy, hasSubcategoryEditorial } from '@/lib/category-copy'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { ListingCard } from '@/components/listings/ListingCard'
import { CatalogListImpression } from '@/components/analytics/CatalogAnalytics'
import type { Listing, Category } from '@/types'
import type { Metadata } from 'next'

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.3dprintingbg.com'

const getCategoryView = cache(async (slug: string, sub: unknown) => {
  const db = await createClient()
  const { data, error } = await db.from('categories').select('*').order('sort_order')
  if (error) throw new Error('Unable to load public categories', { cause: error })
  const categories = (data ?? []) as Category[]
  const category = categories.find(item => item.slug === slug && !item.parent_id)
  if (!category) notFound()
  const scope = categoryScope(categories, category, sub)
  if (!scope) notFound()
  const subCategory = sub === undefined ? undefined : scope[0]
  const subCategories = categories.filter(item => item.parent_id === category.id)
  const { data: listings, error: listingError } = await db.from('listings')
    .select('*, shop:shops!inner(id, name, city, rating, is_active), category:categories(id, name, slug)')
    .eq('is_active', true)
    .eq('shop.is_active', true)
    .eq('is_request_order', false)
    .in('category_id', scope.map(item => item.id))
    .order('promo_rank', { ascending: false })
    .order('created_at', { ascending: false })
    .order('id')
    .limit(48)
  if (listingError) throw new Error('Unable to load category listings', { cause: listingError })
  const url = SITE_URL + catalogHref(`/category/${slug}`, { sub: subCategory?.slug })
  const name = subCategory?.name ?? category.name
  const copy = subCategory ? getSubcategoryCopy(slug, subCategory.slug, name) : getCategoryCopy(name)
  return { category, subCategory, subCategories, listings: listings ?? [], url, name, ...copy }
})

export async function generateStaticParams() {
  const admin = createAdminClient()
  const { data, error } = await admin.from('categories').select('slug').is('parent_id', null)
  if (error) throw new Error('Unable to build category routes', { cause: error })
  return (data ?? []).map(c => ({ slug: c.slug }))
}

export async function generateMetadata({ params, searchParams }: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ sub?: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const { sub } = await searchParams
  const { category, subCategory, listings, url, name, intro } = await getCategoryView(slug, sub)
  const title = `${subCategory ? `${name} — ${category.name}` : name} — обяви за 3D принтиране`
  const description = metaDescription(subCategory ? `${name} — ${intro}` : intro)
  const emptySubcategory = subCategory && !listings.length && !hasSubcategoryEditorial(slug, subCategory.slug)

  return {
    title,
    description,
    alternates: { canonical: url },
    robots: emptySubcategory ? { index: false, follow: true } : undefined,
    openGraph: {
      title,
      description,
      url,
      type: 'website',
      images: [{ url: '/og-image.png', width: 1200, height: 630, alt: '3DPrintingBG' }],
    },
    twitter: { card: 'summary_large_image', title, description, images: ['/og-image.png'] },
  }
}

export const revalidate = 300

export default async function CategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ sub?: string }>
}) {
  const { slug } = await params
  const { sub } = await searchParams
  const { category, subCategory, subCategories, listings, url, name, intro, tips } = await getCategoryView(slug, sub)

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `${name} — 3DPrintingBG`,
    description: intro,
    url,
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
      { '@type': 'ListItem', position: 2, name: category.name, item: `${SITE_URL}/category/${slug}` },
      ...(subCategory ? [{ '@type': 'ListItem', position: 3, name, item: url }] : []),
    ],
  }

  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }} />

      {/* Hero */}
      <section
        className="border-b py-12 px-4"
        style={{ background: 'linear-gradient(180deg, rgba(240,138,36,0.06) 0%, transparent 100%)', borderColor: 'var(--border)' }}
      >
        <div className="max-w-3xl mx-auto text-center">
          <p className="text-xs mb-2" style={{ color: 'var(--muted)' }}>
            <Link href="/" className="hover:underline">Начало</Link> / {subCategory ? <><Link href={`/category/${slug}`} className="hover:underline">{category.name}</Link> / {name}</> : name}
          </p>
          <h1 className="text-3xl md:text-4xl font-black tracking-tight mb-3">
            {name}
          </h1>
          <p className="text-sm md:text-base leading-relaxed" style={{ color: 'var(--muted)' }}>
            {intro}
          </p>
          {slug === 'uslugi' && <p className="text-sm mt-3">
            <Link href="/requests" className="underline">Индивидуални заявки за 3D печат</Link>
          </p>}
        </div>
      </section>

      {/* Subcategory chips */}
      {subCategories.length > 0 && (
        <div className="px-4 max-w-7xl mx-auto pt-5 flex gap-2 flex-wrap">
          <Link href={`/category/${slug}`} className="subchip" data-active={!sub ? 'true' : 'false'}>Всички</Link>
          {subCategories.map(s => (
            <Link key={s.id} href={`/category/${slug}?sub=${s.slug}`} className="subchip" data-active={sub === s.slug ? 'true' : 'false'}>
              {s.name}
            </Link>
          ))}
          <style>{`
            .subchip { display: inline-flex; align-items: center; padding: 6px 14px; border-radius: 8px; font-size: 13px; font-weight: 500; background: transparent; border: 1px solid rgba(255,255,255,0.2); color: var(--text); text-decoration: none; transition: all 0.15s; }
            .subchip:hover { background: rgba(255,255,255,0.08); } .subchip[data-active="true"] { background: var(--accent); border-color: var(--accent); color: #1f1300; font-weight: 700; }
          `}</style>
        </div>
      )}

      {/* Listings */}
      <div className="max-w-7xl mx-auto px-4 py-7">
        {listings && listings.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
            <CatalogListImpression list="category" ids={listings.map(l => l.id)} />
            {listings.map((l, index) => (
              <ListingCard key={l.id} listing={l as Listing} list="category" index={index} />
            ))}
          </div>
        ) : (
          <div className="text-center py-24" style={{ color: 'var(--muted)' }}>
            <p className="font-semibold">Все още няма обяви в тази категория</p>
            <p className="text-sm mt-1">Разгледай всички обяви от началната страница</p>
          </div>
        )}
      </div>

      {/* SEO tips block */}
      <div className="max-w-3xl mx-auto px-4 pb-14">
        <div className="rounded-2xl border p-6" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
          <h2 className="text-sm font-bold mb-2" style={{ color: 'var(--accent)' }}>Полезно да знаеш</h2>
          <p className="text-sm leading-relaxed" style={{ color: 'var(--muted)' }}>{tips}</p>
        </div>
      </div>
    </div>
  )
}
