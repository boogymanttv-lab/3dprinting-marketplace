import Link from 'next/link'
import { GROWTH_GUIDES } from '@/lib/growth-guides'

export function GuideLinks({ material }: { material?: string | null }) {
  const guides = material && ['pla','petg','resin'].includes(material) ? GROWTH_GUIDES.filter(g => g.slug === material) : GROWTH_GUIDES
  return <aside className="my-6 rounded-xl border border-line p-4" aria-label="Ръководства за 3D печат">
    <h2 className="font-semibold">Полезни ръководства</h2>
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-sm">{guides.map(g => <li key={g.slug}><Link className="underline" href={`/guides/${g.slug}`}>{g.title}</Link></li>)}</ul>
    <Link href="/guides" className="mt-2 inline-block text-sm underline">Всички ръководства</Link>
  </aside>
}
