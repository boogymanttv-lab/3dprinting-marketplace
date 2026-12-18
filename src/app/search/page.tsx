import Link from 'next/link'
import { Box, Store, LayoutGrid, ArrowUpRight, Search } from 'lucide-react'
import { EmptyState } from '@/components/ui/States'
import type { Metadata } from 'next'
import { searchPublic } from '@/lib/public-search-server'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Търсене в 3DPrintingBG', robots: { index: false, follow: true }, alternates: { canonical: '/search' } }
const labels = { listing: 'Обяви и услуги', store: 'Магазини и производители', category: 'Категории' }
export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = typeof (await searchParams).q === 'string' ? (await searchParams).q!.trim().slice(0, 120) : ''
  const hits = q.length >= 3 ? await searchPublic(q, 40) : []
  const icons = { listing: Box, store: Store, category: LayoutGrid }
  return <div className="search-page mx-auto max-w-5xl px-4 py-7 sm:px-6">
    <header className="mb-5 border-b border-line pb-5">
      <p className="eyebrow mb-2">Каталог</p>
      <h1 className="text-[30px] font-bold tracking-tight text-ink">Търсене</h1>
    </header>
    <form action="/search" role="search" className="mb-7 flex items-center gap-2 rounded-lg border border-line-strong bg-white p-2 focus-within:ring-2 focus-within:ring-gold/20">
      <Search size={19} className="ml-2 shrink-0 text-muted" aria-hidden="true" />
      <input name="q" defaultValue={q} maxLength={120} minLength={3} className="min-w-0 flex-1 bg-transparent px-1 py-2 text-ink outline-none" aria-label="Търсене" placeholder="Изделия, магазини или категории" />
      <button className="min-h-11 rounded-md bg-gold px-4 font-semibold text-white hover:bg-gold-hover">Търси</button>
    </form>
    {hits.length ? (['listing','store','category'] as const).map(kind => {
      const group = hits.filter(h => h.kind === kind)
      const Icon = icons[kind]
      return group.length > 0 && <section key={kind} className="mb-7">
        <h2 className="mb-3 text-xl font-bold text-ink">{labels[kind]}</h2>
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-white">{group.map(h => <li key={h.id}>
          <Link href={h.href} className="flex items-center gap-3 px-4 py-3 hover:bg-subtle">
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-md bg-gold-soft text-gold"><Icon size={17} aria-hidden="true" /></span>
            <span className="min-w-0 flex-1"><span className="block font-semibold text-ink">{h.label}</span>{h.detail && <span className="block text-sm text-muted">{h.detail}</span>}</span>
            <ArrowUpRight size={16} className="text-muted" aria-hidden="true" />
          </Link>
        </li>)}</ul>
      </section>
    }) : <EmptyState title={q.length < 3 ? 'Въведи поне 3 знака' : 'Няма резултати'} description="Опитай с материал, технология или по-кратка дума."
      action={<Link className="font-semibold text-gold underline underline-offset-4" href="/listings">Разгледай каталога</Link>} />}
  </div>
}
