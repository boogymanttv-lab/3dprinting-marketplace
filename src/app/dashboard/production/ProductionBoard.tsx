'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { formatPrice } from '@/lib/utils'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Input, Select } from '@/components/ui/Input'
import { ProductionView, type ProductionData } from '@/components/manufacturing/ProductionView'
import { STAGES, STAGE_LABELS, type Stage } from '@/lib/manufacturing/spec'

export interface BoardOrder { id: string; number: string; title: string; quantity: number; total: number; status: string; production: ProductionData | null }

const post = (url: string, body: unknown) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

function OrderCard({ order }: { order: BoardOrder }) {
  const router = useRouter()
  const p = order.production
  const next = p ? STAGES.slice(STAGES.indexOf(p.stage) + 1) : []
  const [stage, setStage] = useState<string>(next[0] ?? ''); const [note, setNote] = useState(''); const [tracking, setTracking] = useState('')
  const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  async function act(body: object) {
    setBusy(true); setError('')
    const res = await post(`/api/manufacturing/orders/${order.id}`, body); const out = await res.json().catch(() => null)
    setBusy(false); if (!res.ok) { setError(out?.error ?? 'Грешка. Опитай отново.'); return }
    setNote(''); router.refresh()
  }
  async function photo(file: File | undefined) {
    if (!file) return; setBusy(true); setError('')
    const form = new FormData(); form.set('file', file)
    const res = await fetch(`/api/manufacturing/orders/${order.id}/photos`, { method: 'POST', body: form }); const out = await res.json().catch(() => null)
    setBusy(false); if (!res.ok) { setError(out?.error ?? 'Снимката не се качи.'); return } router.refresh()
  }
  return (
    <li className="space-y-4 rounded-xl border border-line bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0"><p className="font-medium text-ink">{order.title}</p><p className="text-[13px] text-muted">{order.number} · {order.quantity} бр. · {formatPrice(order.total, 'EUR')}</p></div>
        <Badge variant={order.status === 'completed' ? 'success' : 'info'}>{order.status === 'new' ? 'Чака приемане' : p ? STAGE_LABELS[p.stage] : 'Приета'}</Badge>
      </div>
      {order.status === 'new' && <p className="text-sm text-muted">Приеми поръчката в <Link href={`/dashboard/orders?order=${order.id}`} className="font-medium text-ink underline underline-offset-2">Поръчки</Link>, за да започнеш производство.</p>}
      {order.status === 'cancelled' && <p className="text-sm text-muted">Поръчката е отказана.</p>}
      {order.status !== 'new' && order.status !== 'cancelled' && !p && <Button size="sm" loading={busy} onClick={() => act({ action: 'open' })}>Започни производство</Button>}
      {p && <ProductionView data={p} />}
      {p && next.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-[200px_1fr_auto]">
          <Select aria-label="Следващ етап" value={stage} onChange={e => setStage(e.target.value)}>{next.map(s => <option key={s} value={s}>{STAGE_LABELS[s as Stage]}</option>)}</Select>
          <Input aria-label="Бележка към етапа" value={note} maxLength={500} onChange={e => setNote(e.target.value)} placeholder="Бележка за купувача (по желание)" />
          <Button loading={busy} onClick={() => act({ action: 'stage', stage, note, tracking_number: stage === 'shipped' ? tracking : undefined })}>Запиши етапа</Button>
          {stage === 'shipped' && <Input aria-label="Номер за проследяване" className="sm:col-span-3" value={tracking} maxLength={80} onChange={e => setTracking(e.target.value)} placeholder="Номер на товарителница (по желание)" />}
        </div>
      )}
      {p && (
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-muted hover:text-ink">
          <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={e => { void photo(e.target.files?.[0]); e.target.value = '' }} /> + Добави снимка от производството
        </label>
      )}
      {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
    </li>
  )
}

export function ProductionBoard({ orders }: { orders: BoardOrder[] }) {
  return <ul className="space-y-4">{orders.map(o => <OrderCard key={o.id} order={o} />)}</ul>
}
