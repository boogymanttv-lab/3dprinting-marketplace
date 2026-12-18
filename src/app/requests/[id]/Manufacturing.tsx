'use client'

import { Fragment, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Download, Plus, Trash2 } from 'lucide-react'
import { formatPrice, formatDate, formatRelativeTime } from '@/lib/utils'
import { Field, Input, Select, Textarea } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { ModelViewer } from '@/components/manufacturing/LazyModelViewer'
import { PREVIEWABLE, offerTotal, type OfferService } from '@/lib/manufacturing/spec'

const post = async (url: string, body: unknown) => {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => null) as Record<string, unknown> | null
  return { ok: res.ok, data, error: typeof data?.error === 'string' ? data.error : 'Грешка. Опитай отново.' }
}

// ── Files of the request (private): viewer + download via short-lived signed links ──
export interface FileRow { id: string; name: string; ext: string; kind: string; bytes: number }
export function FilesPanel({ files }: { files: FileRow[] }) {
  const firstModel = files.find(f => PREVIEWABLE.has(f.ext)); const [open, setOpen] = useState<string | null>(firstModel?.id ?? null)
  if (!files.length) return null
  async function download(id: string) { const r = await fetch(`/api/manufacturing/files/${id}`, { cache: 'no-store' }); const d = r.ok ? await r.json() : null; if (d?.url) window.location.assign(d.url) }
  const shown = files.find(f => f.id === open)
  return (
    <section aria-label="Файлове" className="mt-8 space-y-3">
      <h2 className="text-base font-semibold text-ink">Файлове</h2>
      {shown && <ModelViewer source={{ fileId: shown.id }} ext={shown.ext} />}
      <ul className="divide-y divide-line rounded-xl border border-line">
        {files.map(f => (
          <li key={f.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
            <button type="button" onClick={() => PREVIEWABLE.has(f.ext) && setOpen(f.id)} className={`min-w-0 truncate text-left ${PREVIEWABLE.has(f.ext) ? 'text-ink hover:underline' : 'text-ink'}`}>{f.name}</button>
            <button type="button" aria-label={`Изтегли ${f.name}`} onClick={() => download(f.id)} className="text-muted hover:text-ink"><Download size={16} /></button>
          </li>
        ))}
      </ul>
    </section>
  )
}

// ── Maker: structured offer ──
export interface OwnOffer { unit_price: number | null; quantity: number | null; services: OfferService[]; shipping_price: number; eta_days: number | null; message: string | null; price: number }
export function OfferFormPro({ requestId, quantity, existing, why }: { requestId: string; quantity: number; existing: OwnOffer | null; why?: { reasons: string[]; warnings: string[] } }) {
  const router = useRouter()
  const [unit, setUnit] = useState(existing?.unit_price != null ? String(existing.unit_price) : existing ? String(existing.price) : '')
  const [qty, setQty] = useState(String(existing?.quantity ?? quantity))
  const [services, setServices] = useState<{ name: string; price: string }[]>((existing?.services ?? []).map(s => ({ name: s.name, price: String(s.price) })))
  const [shipping, setShipping] = useState(String(existing?.shipping_price ?? 0))
  const [eta, setEta] = useState(existing?.eta_days ? String(existing.eta_days) : '')
  const [valid, setValid] = useState('7')
  const [message, setMessage] = useState(existing?.message ?? '')
  const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  const num = (v: string) => (Number.isFinite(Number(v.replace(',', '.'))) ? Number(v.replace(',', '.')) : 0)
  const svc = services.filter(s => s.name.trim()).map(s => ({ name: s.name.trim(), price: num(s.price) }))
  const total = offerTotal(num(unit), Math.max(1, Math.floor(num(qty))), svc, num(shipping))

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setBusy(true)
    const r = await post('/api/manufacturing/offers', { request_id: requestId, unit_price: num(unit), quantity: num(qty), services: svc, shipping_price: num(shipping), eta_days: eta ? num(eta) : null, valid_days: num(valid), message })
    if (!r.ok) { setError(r.error); setBusy(false); return }
    router.refresh(); setBusy(false)
  }
  return (
    <form onSubmit={submit} className="space-y-4 rounded-xl border border-line bg-white p-5">
      <div>
        <h2 className="text-base font-semibold text-ink">{existing ? 'Промени офертата' : 'Изпрати оферта'}</h2>
        <p className="mt-1 text-[13px] text-muted">Общата цена се изчислява автоматично. Предишните версии остават в историята.</p>
      </div>
      {why && (why.reasons.length > 0 || why.warnings.length > 0) && (
        <ul className="space-y-1 rounded-lg bg-subtle p-3 text-[13px] text-muted">
          {why.reasons.map(r => <li key={r}>✓ {r}</li>)}{why.warnings.map(w => <li key={w}>! {w}</li>)}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Цена за бр. (€)" required>{f => <Input {...f} type="number" min="0.01" step="0.01" value={unit} onChange={e => setUnit(e.target.value)} required />}</Field>
        <Field label="Количество" required>{f => <Input {...f} type="number" min="1" step="1" value={qty} onChange={e => setQty(e.target.value)} required />}</Field>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-ink">Допълнителни услуги</legend>
        {services.map((s, i) => (
          <div key={i} className="grid grid-cols-[1fr_96px_36px] gap-2">
            <Input aria-label="Услуга" value={s.name} maxLength={60} onChange={e => setServices(p => p.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="Напр. Боядисване" />
            <Input aria-label="Цена на услугата" type="number" min="0" step="0.01" value={s.price} onChange={e => setServices(p => p.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} />
            <button type="button" aria-label="Премахни услугата" onClick={() => setServices(p => p.filter((_, j) => j !== i))} className="flex items-center justify-center text-muted hover:text-ink"><Trash2 size={16} /></button>
          </div>
        ))}
        {services.length < 8 && <button type="button" onClick={() => setServices(p => [...p, { name: '', price: '0' }])} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"><Plus size={14} /> Добави услуга</button>}
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Доставка (€)">{f => <Input {...f} type="number" min="0" step="0.01" value={shipping} onChange={e => setShipping(e.target.value)} />}</Field>
        <Field label="Срок (дни)">{f => <Input {...f} type="number" min="1" max="365" value={eta} onChange={e => setEta(e.target.value)} />}</Field>
      </div>
      <Field label="Офертата важи">{f => <Select {...f} value={valid} onChange={e => setValid(e.target.value)}>{[['3', '3 дни'], ['7', '7 дни'], ['14', '14 дни'], ['30', '30 дни']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
      <Field label="Съобщение">{f => <Textarea {...f} rows={3} maxLength={1000} value={message} onChange={e => setMessage(e.target.value)} placeholder="Материал, допуски, условия…" />}</Field>
      <div className="flex items-baseline justify-between border-t border-line pt-4"><span className="text-sm text-muted">Общо</span><span className="text-xl font-semibold tabular-nums text-ink">{formatPrice(total, 'EUR')}</span></div>
      {error && <p role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p>}
      <Button type="submit" size="lg" className="w-full" loading={busy}>{busy ? 'Изпращане…' : existing ? 'Запази промените' : 'Изпрати оферта'}</Button>
    </form>
  )
}

// ── Comments (clarifications) on one offer ──
export interface CommentRow { id: string; author_id: string; body: string; created_at: string }
function Thread({ offerId, comments, me, closed }: { offerId: string; comments: CommentRow[]; me: string; closed: boolean }) {
  const router = useRouter(); const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  async function send(e: React.FormEvent) { e.preventDefault(); if (!text.trim()) return; setBusy(true); setError(''); const r = await post(`/api/manufacturing/offers/${offerId}/comments`, { body: text }); setBusy(false); if (!r.ok) { setError(r.error); return } setText(''); router.refresh() }
  return (
    <div className="mt-3 space-y-2">
      {comments.map(c => <p key={c.id} className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${c.author_id === me ? 'ml-auto bg-ink text-white' : 'bg-subtle text-ink'}`}>{c.body}<time className="mt-0.5 block text-[11px] opacity-60">{formatRelativeTime(c.created_at)}</time></p>)}
      {!closed && (
        <form onSubmit={send} className="flex gap-2">
          <Input aria-label="Уточнение" value={text} onChange={e => setText(e.target.value)} maxLength={1000} placeholder="Въпрос или уточнение…" />
          <Button type="submit" variant="secondary" loading={busy}>Изпрати</Button>
        </form>
      )}
      {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
    </div>
  )
}

// ── Buyer: comparison of received offers + accept (creates the order) ──
export interface OfferRow {
  id: string; price: number; currency: string; eta_days: number | null; message: string | null; status: string; created_at: string
  unit_price: number | null; quantity: number | null; services: OfferService[] | null; services_total: number | null; shipping_price: number | null; valid_until: string | null; revision: number; closed_reason: string | null
  shop: { id: string; name: string; slug: string; rating: number; review_count: number } | null
}
export interface RevisionRow { offer_id: string; revision: number; snapshot: { price: number; eta_days: number | null; message: string | null; unit_price: number | null; at: string } }
export interface ComparisonProps { requestId: string; requestOpen: boolean; offers: OfferRow[]; comments: Record<string, CommentRow[]>; revisions: Record<string, RevisionRow[]>; me: string }

export function OfferComparison({ requestId, requestOpen, offers, comments, revisions, me }: ComparisonProps) {
  const router = useRouter()
  const [pick, setPick] = useState<string | null>(null)
  const [attempt] = useState(() => crypto.randomUUID())
  const [pay, setPay] = useState<'cod' | 'in_person' | 'card'>('cod')
  const [phone, setPhone] = useState(''); const [courier, setCourier] = useState('econt'); const [dtype, setDtype] = useState('office'); const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  const live = offers.filter(o => o.status === 'pending' && (!o.valid_until || new Date(o.valid_until) > new Date()))
  const cheapest = live.length > 1 ? Math.min(...live.map(o => o.price)) : null
  const fastest = live.length > 1 ? Math.min(...live.filter(o => o.eta_days).map(o => o.eta_days as number)) : null

  async function accept(offerId: string) {
    setError('')
    if (pay !== 'card' && phone.replace(/[\s()-]/g, '').length < 6) { setError('Въведи телефон за връзка.'); return }
    if (pay === 'cod' && !address.trim()) { setError('Въведи адрес за доставка.'); return }
    setBusy(true)
    const r = await post(`/api/requests/${requestId}/accept`, { offer_id: offerId, payment_method: pay, attempt, buyer_phone: phone, shipping_address: { delivery_type: dtype, courier, address }, needs_invoice: false })
    setBusy(false)
    if (!r.ok) { setError(r.error); router.refresh(); return }
    const d = r.data as { order_id: string | null; next: string }
    router.push(d.order_id ? `/dashboard/my-orders?order=${d.order_id}` : d.next)
  }

  if (!offers.length) return <p className="rounded-lg border border-line bg-subtle p-5 text-sm text-muted">Още няма получени оферти. Провери отново, когато производител изпрати предложение.</p>
  return (
    <div className="space-y-4">
      {live.length > 1 && <section aria-label="Сравнение на активните оферти" className="overflow-hidden rounded-lg border border-line bg-white">
        <h3 className="border-b border-line px-4 py-3 text-sm font-semibold text-ink">Сравнение на активните оферти</h3>
        <ul className="divide-y divide-line">
          {live.map(o => <li key={o.id}>
            <a href={'#offer-' + o.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-3 text-sm hover:bg-subtle">
              <span className="font-medium text-ink">{o.shop?.name ?? 'Магазин'}</span>
              <span className="text-right font-semibold tabular-nums text-ink">{formatPrice(o.price, o.currency)}</span>
              <span className="text-xs text-muted">{o.eta_days ? 'Срок: ' + o.eta_days + ' дни' : 'Срокът не е посочен'}</span>
              <span className="text-right text-xs text-muted">Към офертата ↓</span>
            </a>
          </li>)}
        </ul>
      </section>}
    <ul className="space-y-3">
      {offers.map(o => {
        const expired = o.status === 'pending' && !!o.valid_until && new Date(o.valid_until) <= new Date()
        const canAccept = requestOpen && o.status === 'pending' && !expired
        const rev = revisions[o.id] ?? []
        return (
          <li id={"offer-" + o.id} key={o.id} className="rounded-lg border border-line bg-white p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-medium text-ink">{o.shop ? <Link href={`/stores/${o.shop.slug}`} className="hover:underline">{o.shop.name}</Link> : 'Магазин'}</p>
                <p className="text-[13px] text-muted">{(o.shop?.review_count ?? 0) > 0 ? `${o.shop?.rating.toFixed(1)} · ${o.shop?.review_count} отзива` : 'Още няма отзиви'}</p>
              </div>
              <div className="text-right"><p className="text-xl font-semibold tabular-nums text-ink">{formatPrice(o.price, o.currency)}</p><p className="text-xs text-muted">общо</p></div>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {canAccept && cheapest !== null && o.price === cheapest && <Badge variant="success">Най-ниска цена</Badge>}
              {canAccept && fastest !== null && o.eta_days === fastest && <Badge variant="info">Най-бърза</Badge>}
              {o.status === 'accepted' && <Badge variant="success">Приета</Badge>}
              {o.status === 'declined' && <Badge variant="muted">{o.closed_reason === 'expired' ? 'Изтекла' : 'Отхвърлена'}</Badge>}
              {expired && <Badge variant="muted">Изтекла</Badge>}
              {o.revision > 1 && <Badge variant="outline">Версия {o.revision}</Badge>}
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[13px]">
              {o.unit_price != null && <><dt className="text-muted">Цена за бр.</dt><dd className="text-right tabular-nums text-ink">{formatPrice(o.unit_price, o.currency)} × {o.quantity}</dd></>}
              {(o.services ?? []).map(s => <Fragment key={s.name}><dt className="text-muted">{s.name}</dt><dd className="text-right tabular-nums text-ink">{formatPrice(s.price, o.currency)}</dd></Fragment>)}
              {!!o.shipping_price && <><dt className="text-muted">Доставка</dt><dd className="text-right tabular-nums text-ink">{formatPrice(o.shipping_price, o.currency)}</dd></>}
              {o.eta_days && <><dt className="text-muted">Срок</dt><dd className="text-right text-ink">~{o.eta_days} дни</dd></>}
              {o.valid_until && <><dt className="text-muted">Валидна до</dt><dd className="text-right text-ink">{formatDate(o.valid_until)}</dd></>}
            </dl>
            {o.message && <p className="mt-3 rounded-lg bg-subtle p-3 text-sm text-ink">{o.message}</p>}
            {rev.length > 0 && (
              <details className="mt-3 text-[13px] text-muted"><summary className="cursor-pointer">История на промените ({rev.length})</summary>
                <ul className="mt-2 space-y-1">{rev.map(r => <li key={r.revision}>Версия {r.revision}: {formatPrice(r.snapshot.price, o.currency)}{r.snapshot.eta_days ? ` · ${r.snapshot.eta_days} дни` : ''} <span className="opacity-70">({formatDate(r.snapshot.at)})</span></li>)}</ul></details>
            )}
            <details className="mt-3 text-[13px]"><summary className="cursor-pointer text-muted">Уточнения ({(comments[o.id] ?? []).length})</summary>
              <Thread offerId={o.id} comments={comments[o.id] ?? []} me={me} closed={o.status === 'declined' || expired || !requestOpen && o.status !== 'accepted'} /></details>
            {canAccept && (pick === o.id ? (
              <div className="mt-4 space-y-3 border-t border-line pt-4">
                <Field label="Плащане">{f => <Select {...f} value={pay} onChange={e => setPay(e.target.value as typeof pay)}><option value="cod">Наложен платеж</option><option value="in_person">Плащане на ръка</option><option value="card">С карта (следваща стъпка)</option></Select>}</Field>
                {pay !== 'card' && <Field label="Телефон" required>{f => <Input {...f} type="tel" value={phone} onChange={e => setPhone(e.target.value)} />}</Field>}
                {pay === 'cod' && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Куриер">{f => <Select {...f} value={courier} onChange={e => setCourier(e.target.value)}><option value="econt">Еконт</option><option value="speedy">Спиди</option><option value="pigeon">Пиджън</option></Select>}</Field>
                    <Field label="Доставка до">{f => <Select {...f} value={dtype} onChange={e => setDtype(e.target.value)}><option value="office">Офис</option><option value="address">Адрес</option></Select>}</Field>
                    <div className="sm:col-span-2"><Field label="Адрес / офис" required>{f => <Input {...f} value={address} onChange={e => setAddress(e.target.value)} maxLength={500} />}</Field></div>
                  </div>
                )}
                {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
                <div className="flex gap-2"><Button type="button" onClick={() => accept(o.id)} loading={busy}>{busy ? 'Обработка…' : 'Приеми и поръчай'}</Button><Button type="button" variant="ghost" onClick={() => setPick(null)}>Отказ</Button></div>
                <p className="text-xs text-muted">Приемането затваря заявката и отказва останалите оферти.</p>
              </div>
            ) : <div className="mt-4"><Button type="button" size="sm" onClick={() => { setPick(o.id); setError('') }}>Приеми офертата</Button></div>)}
          </li>
        )
      })}
    </ul>
    </div>
  )
}

// ── Maker: own offer thread ──
export function OwnOfferThread({ offerId, comments, me, closed }: { offerId: string; comments: CommentRow[]; me: string; closed: boolean }) {
  return <details className="rounded-xl border border-line bg-white p-4 text-sm" open={comments.length > 0}><summary className="cursor-pointer font-medium text-ink">Уточнения с купувача ({comments.length})</summary><Thread offerId={offerId} comments={comments} me={me} closed={closed} /></details>
}
