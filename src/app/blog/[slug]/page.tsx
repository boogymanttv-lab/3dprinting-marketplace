import Link from 'next/link'
import { GuideLinks } from '@/components/growth/GuideLinks'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { getPublishedPost, getPublishedPosts, readMinutes } from '@/lib/blog'
import { RichText } from '@/components/blog/RichText'
import { editorialDescription } from '@/lib/seo'

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.3dprintingbg.com'

export const revalidate = 300

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const post = await getPublishedPost(slug)
  if (!post) return { title: 'Статията не е намерена', robots: { index: false, follow: false } }

  const image = post.cover_url ?? '/og-image.png?v=1'
  const description = editorialDescription(post.title, post.excerpt)
  return {
    title: post.title,
    description,
    alternates: { canonical: `${SITE_URL}/blog/${slug}` },
    openGraph: {
      title: post.title,
      description,
      url: `${SITE_URL}/blog/${slug}`,
      type: 'article',
      publishedTime: post.published_at,
      modifiedTime: post.updated_at,
      images: [{ url: image, width: 1200, height: 630, alt: post.title }],
    },
    twitter: { card: 'summary_large_image', title: post.title, description, images: [image] },
  }
}

export default async function BlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const post = await getPublishedPost(slug)
  if (!post) notFound()

  const related = (await getPublishedPosts()).filter(p => p.id !== post.id).slice(0, 3)

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: post.title,
    description: post.excerpt,
    image: post.cover_url ? [post.cover_url] : undefined,
    datePublished: post.published_at,
    dateModified: post.updated_at,
    author: { '@type': 'Organization', name: '3DPrintingBG' },
    publisher: { '@type': 'Organization', name: '3DPrintingBG' },
    mainEntityOfPage: `${SITE_URL}/blog/${slug}`,
  }
  const breadcrumbs = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Начало', item: SITE_URL },
      { '@type': 'ListItem', position: 2, name: 'Блог', item: `${SITE_URL}/blog` },
      { '@type': 'ListItem', position: 3, name: post.title, item: `${SITE_URL}/blog/${slug}` },
    ],
  }

  return (
    <article className="max-w-3xl mx-auto px-4 py-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbs).replace(/</g, '\\u003c') }} />

      <p className="text-xs mb-4 text-muted">
        <Link href="/" className="hover:underline">Начало</Link> / <Link href="/blog" className="hover:underline">Блог</Link>
      </p>

      <h1 className="text-2xl md:text-3xl font-black tracking-tight mb-3">{post.title}</h1>
      <p className="text-xs mb-8 text-muted">
        {new Date(post.published_at).toLocaleDateString('bg-BG')} · {readMinutes(post.content)} мин. четене
      </p>

      {post.cover_url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={post.cover_url} alt={post.title} className="w-full rounded-2xl mb-8 object-cover max-h-96" />
      )}

      <RichText content={post.content} />

      {related.length > 0 && (
        <div className="mt-12 pt-6 border-t border-line">
          <h2 className="text-sm font-bold mb-3 text-muted">Още от блога</h2>
          <ul className="space-y-2">
            {related.map(r => (
              <li key={r.id}>
                <Link href={`/blog/${r.slug}`} className="text-sm font-semibold hover:underline text-gold">
                  {r.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-10 pt-6 border-t border-line">
        <Link href="/blog" className="text-sm font-semibold text-gold">
          ← Обратно към блога
        </Link>
      </div>
      <GuideLinks />
    </article>
  )
}
