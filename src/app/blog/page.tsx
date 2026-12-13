import Link from 'next/link'
import type { Metadata } from 'next'
import { getPublishedPosts, readMinutes } from '@/lib/blog'

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.3dprintingbg.com'

export const revalidate = 300

const metadata: Metadata = {
  title: 'Блог — съвети за 3D печат',
  description: 'Наръчници и съвети за 3D печат: избор на филамент, поддръжка на принтер, цени, идеи за подаръци и как да продаваш в 3DPrintingBG.',
  alternates: { canonical: `${SITE_URL}/blog` },
}

export async function generateMetadata(): Promise<Metadata> {
  const posts = await getPublishedPosts()
  return { ...metadata, robots: posts.length ? undefined : { index: false, follow: true } }
}

export default async function BlogIndexPage() {
  const posts = await getPublishedPosts()

  return (
    <div className="max-w-4xl mx-auto px-4 py-12">
      <div className="text-center mb-10">
        <h1 className="text-3xl md:text-4xl font-black tracking-tight mb-3">Блог</h1>
        <p className="text-sm md:text-base" style={{ color: 'var(--muted)' }}>
          Съвети, наръчници и идеи за света на 3D принтирането
        </p>
      </div>

      {posts.length === 0 ? (
        <p className="text-center text-sm" style={{ color: 'var(--muted)' }}>Скоро ще има нови статии.</p>
      ) : (
        <div className="space-y-4">
          {posts.map(post => (
            <Link key={post.id} href={`/blog/${post.slug}`} style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}>
              <article
                className="rounded-2xl border overflow-hidden transition-all hover:-translate-y-0.5 sm:flex"
                style={{ background: 'var(--card)', borderColor: 'var(--border)' }}
              >
                {post.cover_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={post.cover_url} alt="" loading="lazy"
                    className="w-full sm:w-56 h-40 sm:h-auto object-cover flex-shrink-0" />
                )}
                <div className="p-6">
                  <h2 className="text-lg font-bold mb-2">{post.title}</h2>
                  <p className="text-sm leading-relaxed mb-3" style={{ color: 'var(--muted)' }}>{post.excerpt}</p>
                  <p className="text-xs" style={{ color: 'var(--muted)' }}>
                    {new Date(post.published_at).toLocaleDateString('bg-BG')} · {readMinutes(post.content)} мин. четене
                  </p>
                </div>
              </article>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
