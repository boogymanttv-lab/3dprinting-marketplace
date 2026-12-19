import { cache } from 'react'
import { GuideLinks } from '@/components/growth/GuideLinks'
import { catalogHref, categoryScope, metaDescription } from '@/lib/seo'
import { getCategoryCopy, getSubcategoryCopy, hasSubcategoryEditorial } from '@/lib/category-copy'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { ListingCard } from '@/components/listings/ListingCard'
import { EmptyState } from '@/components/ui/States'
import { ButtonLink } from '@/components/ui/Button'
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
    .select('*, shop:shops!inner(id, name, city, rating, is_active, created_at, verified_at, top_at, stripe_connect_charges_enabled), category:categories(id, name, slug)')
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
      images: [{ url: '/og-image.png?v=1', width: 1200, height: 630, alt: '3DPrintingBG' }],
    },
    twitter: { card: 'summary_large_image', title, description, images: ['/og-image.png?v=1'] },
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

      <section className="public-intro border-b border-line bg-subtle px-4 py-7 md:py-9">
        <div className="mx-auto max-w-[1560px]">
          <nav aria-label="Навигация" className="mb-4 text-[13px] text-muted">
            <Link href="/" className="hover:text-ink">Начало</Link> / {subCategory ? <><Link href={`/category/${slug}`} className="hover:text-ink">{category.name}</Link> / <span className="text-ink">{name}</span></> : <span className="text-ink">{name}</span>}
          </nav>
          <h1 className="text-[32px] leading-tight font-semibold tracking-[-0.02em] text-ink md:text-4xl">{name}</h1>
          <GuideLinks />
          <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted">{intro}</p>
          {slug === 'uslugi' && <p className="mt-3 text-sm"><Link href="/requests" className="font-medium text-ink underline underline-offset-4">Индивидуални заявки за 3D печат</Link></p>}
        </div>
      </section>

      {subCategories.length > 0 && (
        <nav aria-label="Подкатегории" className="mx-auto flex max-w-[1560px] flex-wrap gap-2 px-4 pt-6">
          {[{ href: `/category/${slug}`, label: 'Всички', active: !sub }, ...subCategories.map(s => ({ href: `/category/${slug}?sub=${s.slug}`, label: s.name, active: sub === s.slug }))].map(c => (
            <Link key={c.href} href={c.href} aria-current={c.active ? 'true' : undefined}
              className={`inline-flex h-9 items-center rounded-md border px-4 text-sm font-medium transition-colors ${c.active ? 'border-gold bg-gold-soft text-gold' : 'border-line-strong bg-white text-ink hover:border-ink'}`}>{c.label}</Link>
          ))}
        </nav>
      )}

      <div className="mx-auto max-w-[1560px] px-4 py-6">
        {listings && listings.length > 0 ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            <CatalogListImpression list="category" ids={listings.map(l => l.id)} />
            {listings.map((l, index) => <ListingCard key={l.id} headingLevel="h2" listing={l as Listing} list="category" index={index} />)}
          </div>
        ) : (
          <EmptyState title="Още няма обяви в тази категория" description="Разгледай всички обяви в каталога." action={<ButtonLink href="/listings" variant="secondary">Към каталога</ButtonLink>} />
        )}
      </div>

      <div className="mx-auto max-w-3xl px-4 pb-14">
        <aside className="rounded-xl border border-line bg-subtle p-6">
          <h2 className="text-sm font-semibold text-ink">Полезно да знаеш</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">{tips}</p>
        </aside>
      </div>
    </div>
  )
}
