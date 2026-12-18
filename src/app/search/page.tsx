import Link from 'next/link'
import type { Metadata } from 'next'
import { searchPublic } from '@/lib/public-search-server'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Търсене в 3DPrintingBG', robots: { index: false, follow: true }, alternates: { canonical: '/search' } }
const labels = { listing: 'Обяви и услуги', store: 'Магазини и производители', category: 'Категории' }
export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = typeof (await searchParams).q === 'string' ? (await searchParams).q!.trim().slice(0, 120) : ''
  const hits = q.length >= 3 ? await searchPublic(q, 40) : []
  return <main className="mx-auto max-w-4xl px-4 py-10">
    <h1 className="text-3xl font-semibold">Търсене</h1>
    <form action="/search" className="my-6 flex gap-2">
      <input name="q" defaultValue={q} maxLength={120} minLength={3} className="min-w-0 flex-1 rounded-lg border border-line px-3 py-2" aria-label="Търсене" />
      <button className="rounded-lg bg-ink px-4 text-white">Търси</button>
    </form>
    {hits.length ? (['listing','store','category'] as const).map(kind => {
      const group = hits.filter(h => h.kind === kind)
      return group.length > 0 && <section key={kind} className="mb-8"><h2 className="mb-3 text-xl font-semibold">{labels[kind]}</h2>
        <ul className="space-y-2">{group.map(h => <li key={h.id}><Link className="underline" href={h.href}>{h.label}</Link>{h.detail && <span className="ml-2 text-muted">{h.detail}</span>}</li>)}</ul></section>
    }) : <p>Няма резултати. Опитай с материал, технология или по-кратка дума. <Link className="underline" href="/listings">Разгледай каталога</Link>.</p>}
  </main>
}
