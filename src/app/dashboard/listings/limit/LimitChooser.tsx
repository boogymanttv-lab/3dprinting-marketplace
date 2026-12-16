'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { buttonClass } from '@/components/ui/Button'
import { formatPrice } from '@/lib/utils'

type Row = { id: string; title: string; price: number; currency: string; created_at: string }

export function LimitChooser({ listings, chosen, futureCap }: { listings: Row[]; chosen: string[]; futureCap: number | null }) {
  const router = useRouter()
  const [selected, setSelected] = useState<Set<string>>(new Set(chosen))
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const over = futureCap !== null && selected.size > futureCap
  const keptByDefault = futureCap === null ? listings.length : Math.max(futureCap - selected.size, 0)

  function toggle(id: string) {
    setSelected(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })
  }

  async function save() {
    setBusy(true); setMessage(null)
    const res = await fetch('/api/dashboard/plan-transition/choose', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ listingIds: [...selected] }) }).catch(() => null)
    const body = await res?.json().catch(() => null)
    setBusy(false)
    if (res?.ok) { setMessage({ ok: true, text: 'Изборът е запазен.' }); router.refresh() } else setMessage({ ok: false, text: body?.error ?? 'Изборът не беше запазен.' })
  }

  return (
    <div>
      <p className="mb-3 text-sm text-muted" aria-live="polite">
        Избрани: <strong className="text-ink">{selected.size}</strong>{futureCap !== null && <> от {futureCap}</>}.
        {futureCap !== null && keptByDefault > 0 && ` Ако не изчерпиш лимита, останалите места се попълват автоматично с най-скоро публикуваните обяви (${keptByDefault}).`}
      </p>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
        {listings.map(listing => (
          <li key={listing.id}>
            <label className="flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-subtle/60">
              <input type="checkbox" checked={selected.has(listing.id)} onChange={() => toggle(listing.id)} className="size-4" />
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{listing.title}</span>
              <span className="text-sm text-muted tabular-nums">{formatPrice(listing.price, listing.currency)}</span>
            </label>
          </li>
        ))}
      </ul>
      {over && <p role="alert" className="mt-3 text-sm text-danger">Избрал си повече обяви от лимита ({futureCap}).</p>}
      {message && <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'mt-3 text-sm text-success' : 'mt-3 text-sm text-danger'}>{message.text}</p>}
      <button type="button" onClick={save} disabled={busy || over} className={buttonClass('primary', 'md', 'mt-4')}>{busy ? 'Запазване…' : 'Запази избора'}</button>
    </div>
  )
}
