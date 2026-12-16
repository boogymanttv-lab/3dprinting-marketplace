import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { ruleEnabled } from '@/lib/foundation/rules'
import { NOT_RANKING_FACTORS, RANKING_SORTS } from '@/lib/ranking-info'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Как работи класирането', alternates: { canonical: '/kak-raboti-klasiraneto' } }

// Disabled (404) until the owner enables `ranking_transparency` after legal review.
export default async function RankingPage() {
  if (!(await ruleEnabled('ranking_transparency'))) notFound()
  return (
    <div className="max-w-3xl mx-auto px-4 py-10">
      <Link href="/" className="inline-flex items-center gap-2 text-sm mb-6"><ArrowLeft size={16} /> Начало</Link>
      <h1 className="text-3xl font-black mb-2">Как работи класирането</h1>
      <p className="mb-8 text-sm text-muted">Основните параметри, по които се подреждат обявите при търсене и разглеждане.</p>
      <div className="space-y-4 text-sm leading-relaxed text-ink">
        {RANKING_SORTS.map(s => (
          <section key={s.key} className="rounded-xl border border-line bg-white p-4">
            <h2 className="font-semibold">{s.label}</h2>
            <p className="mt-1 text-muted">{s.text}</p>
          </section>
        ))}
        <section>
          <h2 className="font-semibold mb-2">Какво не влияе на реда</h2>
          <ul className="list-disc pl-5 space-y-1 text-muted">{NOT_RANKING_FACTORS.map(t => <li key={t}>{t}</li>)}</ul>
        </section>
      </div>
    </div>
  )
}
