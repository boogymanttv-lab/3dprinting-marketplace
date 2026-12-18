import Link from 'next/link'
import type { Metadata } from 'next'
import { GROWTH_GUIDES } from '@/lib/growth-guides'
import { Container } from '@/components/ui/Layout'

export const metadata: Metadata = {
  title: 'Ръководства за 3D печат', description: 'Практически ръководства за материали, технологии и заявки за 3D печат.',
  alternates: { canonical: '/guides' },
  openGraph: { title: 'Ръководства за 3D печат', description: 'Материали и технологии за 3D печат.', url: '/guides', images: ['/og-image.png'] },
}
export default function Guides() {
  return <Container className="py-10"><h1 className="text-3xl font-semibold">Ръководства за 3D печат</h1>
    <ul className="mt-6 grid gap-4 sm:grid-cols-2">{GROWTH_GUIDES.map(g => <li key={g.slug} className="rounded-xl border border-line p-5">
      <Link className="text-lg font-semibold underline" href={`/guides/${g.slug}`}>{g.title}</Link><p className="mt-2 text-muted">{g.description}</p>
    </li>)}</ul></Container>
}
