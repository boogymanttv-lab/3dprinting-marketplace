import Link from 'next/link'
import type { Metadata } from 'next'
import { GROWTH_GUIDES } from '@/lib/growth-guides'
import { Container } from '@/components/ui/Layout'
import { PageIntro } from '@/components/layout/PageIntro'
import { ArrowUpRight, BookOpen } from 'lucide-react'

export const metadata: Metadata = {
  title: 'Ръководства за 3D печат', description: 'Практически ръководства за материали, технологии и заявки за 3D печат.',
  alternates: { canonical: '/guides' },
  openGraph: { title: 'Ръководства за 3D печат', description: 'Материали и технологии за 3D печат.', url: '/guides', images: ['/og-image.png?v=1'] },
}
export default function Guides() {
  return <>
    <PageIntro crumbs={[{ label: 'Начало', href: '/' }, { label: 'Ръководства' }]} eyebrow="Библиотека"
      title="Ръководства за 3D печат" lead="Практически насоки за избор на материал, технология и подготовка на заявка." />
    <Container className="py-8 md:py-12">
      <ul className="grid gap-x-8 md:grid-cols-2">{GROWTH_GUIDES.map((g, index) => <li key={g.slug} className="border-b border-line">
        <Link className="group flex items-start gap-4 py-5" href={`/guides/${g.slug}`}>
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-md bg-gold-soft text-gold"><BookOpen size={19} aria-hidden="true" /></span>
          <span className="min-w-0 flex-1"><span className="block text-xs font-medium text-muted">Ръководство {String(index + 1).padStart(2, '0')}</span>
            <span className="mt-1 block text-lg font-semibold text-ink group-hover:text-gold">{g.title}</span>
            <span className="mt-1 block text-sm leading-relaxed text-muted">{g.description}</span></span>
          <ArrowUpRight size={17} className="shrink-0 text-muted" aria-hidden="true" />
        </Link>
      </li>)}</ul>
    </Container>
  </>
}
