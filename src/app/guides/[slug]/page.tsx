import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { GROWTH_GUIDES } from '@/lib/growth-guides'
import { Container } from '@/components/ui/Layout'

const base = 'https://www.3dprintingbg.com'
type Props = { params: Promise<{ slug: string }> }
export function generateStaticParams() { return GROWTH_GUIDES.map(g => ({ slug: g.slug })) }
export const dynamicParams = false
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const guide = GROWTH_GUIDES.find(x => x.slug === slug)
  if (!guide) return { robots: { index: false, follow: false } }
  const url = `${base}/guides/${slug}`
  return { title: guide.title, description: guide.description, alternates: { canonical: url },
    openGraph: { type: 'article', title: guide.title, description: guide.description, url, images: [`${base}/og-image.png?v=1`] },
    twitter: { card: 'summary_large_image', title: guide.title, description: guide.description, images: [`${base}/og-image.png?v=1`] } }
}
export default async function Guide({ params }: Props) {
  const { slug } = await params
  const guide = GROWTH_GUIDES.find(x => x.slug === slug)
  if (!guide) notFound()
  const json = { '@context': 'https://schema.org', '@type': 'Article', headline: guide.title, description: guide.description,
    mainEntityOfPage: `${base}/guides/${slug}`, author: { '@type': 'Organization', name: '3DPrintingBG' } }
  return <Container className="py-10"><nav aria-label="Навигация" className="mb-5 text-sm text-muted"><Link href="/guides" className="underline">Ръководства</Link> / {guide.title}</nav>
    <article className="max-w-3xl space-y-5"><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(json).replace(/</g, '\\u003c') }} />
      <h1 className="text-3xl font-semibold">{guide.title}</h1><p className="text-lg text-muted">{guide.description}</p>
      {guide.sections.map(([title, text]) => <section key={title}><h2 className="mb-2 text-xl font-semibold">{title}</h2><p>{text}</p></section>)}
      {'source' in guide && <p className="text-sm"><a className="underline" href={guide.source} rel="noreferrer">Технически източник</a></p>}
      <div className="flex flex-wrap gap-4"><Link className="underline" href={guide.catalog}>Разгледай каталога</Link><Link className="underline" href="/requests/new">Поискай оферта</Link></div>
      <section><h2 className="font-semibold">Още ръководства</h2><ul>{GROWTH_GUIDES.filter(x => x.slug !== slug).map(x => <li key={x.slug}><Link className="underline" href={`/guides/${x.slug}`}>{x.title}</Link></li>)}</ul></section>
    </article></Container>
}
