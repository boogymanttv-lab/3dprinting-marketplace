import type { MetadataRoute } from 'next'
import { createAdminClient } from '@/lib/supabase/admin'
import { isBlogSchemaUnavailable } from '@/lib/blog'
import { hasSubcategoryEditorial } from '@/lib/category-copy'
import { catalogHref } from '@/lib/seo'
import { BULGARIAN_CITIES } from '@/lib/cities'
import { GROWTH_GUIDES } from '@/lib/growth-guides'

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.3dprintingbg.com'

export const revalidate = 300

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const admin = createAdminClient()

  const [{ data: listings, error: listingError }, { data: shops, error: shopError }, { data: categories, error: categoryError }] = await Promise.all([
    admin
      .from('listings')
      .select('id, updated_at, city, category_id, shop:shops!inner(is_active)')
      .eq('is_active', true)
      .eq('shop.is_active', true)
      .eq('is_request_order', false)
      .limit(5000),
    admin
      .from('shops')
      .select('slug, updated_at, city')
      .eq('is_active', true)
      .limit(2000),
    admin
      .from('categories')
      .select('id, slug, parent_id'),
  ])

  const error = listingError ?? shopError ?? categoryError
  if (error) throw new Error('Unable to load the public sitemap', { cause: error })

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${BASE_URL}/guides`, changeFrequency: 'monthly', priority: 0.5 },
    ...GROWTH_GUIDES.map(g => ({ url: `${BASE_URL}/guides/${g.slug}`, changeFrequency: 'monthly' as const, priority: 0.5 })) ,
    { url: `${BASE_URL}/`, changeFrequency: 'hourly', priority: 1 },
    { url: `${BASE_URL}/stores`, changeFrequency: 'daily', priority: 0.8 },
    { url: `${BASE_URL}/listings`, changeFrequency: 'hourly', priority: 0.9 },
    { url: `${BASE_URL}/custom`, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${BASE_URL}/how-it-works`, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${BASE_URL}/help`, changeFrequency: 'monthly', priority: 0.4 },
    { url: `${BASE_URL}/plans`, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${BASE_URL}/terms`, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${BASE_URL}/privacy`, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${BASE_URL}/safety`, changeFrequency: 'yearly', priority: 0.3 },
    { url: `${BASE_URL}/faq`, changeFrequency: 'monthly', priority: 0.4 },
    { url: `${BASE_URL}/requests`, changeFrequency: 'hourly', priority: 0.7 },
  ]

  const { data: blogPosts, error: blogError } = await admin
    .from('blog_posts')
    .select('slug, updated_at')
    .eq('is_published', true)
    .lte('published_at', new Date().toISOString())

  if (blogError && !isBlogSchemaUnavailable(blogError)) throw new Error('Unable to load published sitemap articles', { cause: blogError })
  if (blogPosts?.length) staticRoutes.push({ url: `${BASE_URL}/blog`, changeFrequency: 'weekly', priority: 0.5 })

  const blogRoutes: MetadataRoute.Sitemap = (blogPosts ?? []).map(p => ({
    url: `${BASE_URL}/blog/${p.slug}`,
    lastModified: new Date(p.updated_at),
    changeFrequency: 'monthly',
    priority: 0.5,
  }))

  const listingRoutes: MetadataRoute.Sitemap = (listings ?? []).map(l => ({
    url: `${BASE_URL}/listings/${l.id}`,
    lastModified: l.updated_at ? new Date(l.updated_at) : undefined,
    changeFrequency: 'weekly',
    priority: 0.7,
  }))

  const shopRoutes: MetadataRoute.Sitemap = (shops ?? []).map(s => ({
    url: `${BASE_URL}/stores/${s.slug}`,
    lastModified: s.updated_at ? new Date(s.updated_at) : undefined,
    changeFrequency: 'weekly',
    priority: 0.6,
  }))

  const parents = (categories ?? []).filter(c => !c.parent_id)
  const subs = (categories ?? []).filter(c => c.parent_id)
  const liveCategoryIds = new Set((listings ?? []).map(listing => listing.category_id))
  const subRoutes: MetadataRoute.Sitemap = subs.flatMap(sc => {
    const parent = parents.find(p => p.id === sc.parent_id)
    return parent && (liveCategoryIds.has(sc.id) || hasSubcategoryEditorial(parent.slug, sc.slug)) ? [{
      url: BASE_URL + catalogHref(`/category/${parent.slug}`, { sub: sc.slug }),
      changeFrequency: 'daily' as const,
      priority: 0.6,
    }] : []
  })

  const categoryRoutes: MetadataRoute.Sitemap = parents.map(c => ({
    url: `${BASE_URL}/category/${c.slug}`,
    changeFrequency: 'daily',
    priority: 0.7,
  }))

  const publicCities = Array.from(new Set([...(shops ?? []), ...(listings ?? [])]
    .flatMap(item => item.city ? [item.city.toLowerCase()] : [])))
  const cityRoutes: MetadataRoute.Sitemap = BULGARIAN_CITIES
    .filter(city => publicCities.some(name => name.includes(city.name.toLowerCase())))
    .map(city => ({
      url: `${BASE_URL}/grad/${city.slug}`,
      changeFrequency: 'daily',
      priority: 0.6,
    }))

  return [...staticRoutes, ...blogRoutes, ...categoryRoutes, ...subRoutes, ...cityRoutes, ...shopRoutes, ...listingRoutes]
}
