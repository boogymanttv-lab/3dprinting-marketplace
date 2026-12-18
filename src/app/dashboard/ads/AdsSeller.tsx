'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { trackAnalytics } from '@/lib/analytics'
import { Megaphone, Package, Store } from 'lucide-react'
import { ListingCard } from '@/components/listings/ListingCard'
import { AdSlot } from '@/components/ads/AdSlot'
import { ShopPromoCard } from '@/components/ads/Promoted'
import { SponsoredFrame } from '@/components/ads/Sponsored'
import { Badge, type BadgeVariant } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Field, Input, Select } from '@/components/ui/Input'
import {
  AD_CAMPAIGN_STATUS_LABELS, AD_KIND_LABELS, AD_SELLER_ACTIONS, AD_IMAGE_MAX_BYTES, AD_RECOMMENDED_SIZE, adTotalCents, ctr, formatEur,
  type AdCampaignStatus, type AdKind, type AdPlacement,
} from '@/lib/ads'
import type { Listing } from '@/types'

type Placement = AdPlacement & { buyable: boolean }
type Availability = { ok: boolean; free: number; capacity: number } | null
export interface SellerCampaignRow {
  id: string; kind: AdKind; slot: string; title: string; status: AdCampaignStatus; starts_at: string; ends_at: string; days: number | null
  amount_cents: number | null; review_note: string | null; image_url: string | null; refund_needed: boolean; impressions: number; clicks: number
}
interface ShopInfo { id: string; name: string; slug: string; logo_url: string | null; city: string | null; description: string | null; rating: number; review_count: number }

const KIND_INFO: Record<AdKind, { icon: typeof Package; text: string }> = {
  listing: { icon: Package, text: 'Твоя обява се показва на видно място в каталога и на началната страница.' },
  shop: { icon: Store, text: 'Профилът на магазина ти се показва в блока с производители.' },
  banner: { icon: Megaphone, text: 'Твое изображение с връзка към адрес по избор — широк или страничен банер.' },
}
const STATUS_VARIANT: Record<AdCampaignStatus, BadgeVariant> = { draft: 'muted', pending_review: 'warning', rejected: 'danger', approved: 'info', scheduled: 'success', active: 'success', paused: 'warning', ended: 'neutral', canceled: 'neutral' }
const day = (iso: string) => iso.slice(0, 10)
const tomorrow = () => new Date(Date.now() + 86400000).toISOString().slice(0, 10)

export function AdsSeller({ salesEnabled, maxAhead, placements, listings, shop, rows }: {
  salesEnabled: boolean; maxAhead: number; placements: Placement[]; listings: Listing[]; shop: ShopInfo; rows: SellerCampaignRow[]
}) {
  const router = useRouter()
  const [kind, setKind] = useState<AdKind>('listing')
  const [slotChoice, setSlotChoice] = useState('')
  const [listingId, setListingId] = useState(listings[0]?.id ?? '')
  const [title, setTitle] = useState(''); const [alt, setAlt] = useState(''); const [url, setUrl] = useState('')
  const [file, setFile] = useState<File | null>(null); const [fileUrl, setFileUrl] = useState<string | null>(null)
  const [start, setStart] = useState(tomorrow()); const [rawDays, setDays] = useState(7)
  const [avail, setAvail] = useState<Record<string, Availability>>({})
  const [busy, setBusy] = useState(false); const [error, setError] = useState('')

  const options = useMemo(() => placements.filter(p => p.kind === kind), [placements, kind])
  // derived, not synchronised in effects: the chosen placement falls back to the first buyable one of the kind; the duration is clamped to the placement's limits
  const placement = options.find(p => p.key === slotChoice) ?? options.find(p => p.buyable) ?? options[0] ?? null
  const slot = placement?.key ?? ''
  const days = placement && Number.isInteger(rawDays) ? Math.min(Math.max(rawDays, placement.min_days), placement.max_days) : rawDays
  useEffect(() => () => { if (fileUrl) URL.revokeObjectURL(fileUrl) }, [fileUrl])
  useEffect(() => {
    if (!salesEnabled || !Number.isInteger(days)) return
    const t = setTimeout(async () => {
      const res = await fetch(`/api/seller/ads/availability?start=${start}&days=${days}`).catch(() => null)
      if (!res?.ok) return
      const data = await res.json() as { placements: { key: string; availability: Availability }[] }
      setAvail(Object.fromEntries(data.placements.map(p => [p.key, p.availability])))
    }, 300)
    return () => clearTimeout(t)
  }, [start, days, salesEnabled])

  const perDay = placement?.price_per_day_cents ?? null
  const total = perDay != null ? adTotalCents(days, perDay) : null
  const slotFree = placement ? avail[placement.key]?.ok !== false : false
  const listing = listings.find(l => l.id === listingId)
  const ready = salesEnabled && placement?.buyable && slotFree && total != null && (kind !== 'listing' || listing) && (kind !== 'banner' || (file && title.trim().length >= 3 && url.trim()))

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    const fd = new FormData()
    fd.set('kind', kind); fd.set('slot', slot); fd.set('start', start); fd.set('days', String(days))
    if (kind === 'listing') fd.set('listing_id', listingId)
    if (kind === 'banner') { fd.set('title', title); fd.set('image_alt', alt); fd.set('target_url', url); if (file) fd.set('image', file) }
    const res = await fetch('/api/seller/ads', { method: 'POST', body: fd })
    const data = await res.json().catch(() => null)
    if (!res.ok) { setBusy(false); setError(data?.error ?? 'Кампанията не беше записана.'); return }
    const sub = await fetch(`/api/seller/ads/${data.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'submit' }) })
    setBusy(false)
    if (!sub.ok) { setError((await sub.json().catch(() => null))?.error ?? 'Кампанията е запазена като чернова, но не беше изпратена.'); router.refresh(); return }
    trackAnalytics('ad_campaign_submitted', undefined)
    setFile(null); setFileUrl(null); setTitle(''); setAlt(''); setUrl(''); router.refresh()
  }

  const banner = kind === 'banner' && fileUrl && placement ? { id: 'preview', title: title || 'Заглавие', advertiser: shop.name, slot: placement.key as 'home_left', image_url: fileUrl, image_alt: alt, target_url: url || 'https://example.com' } : null

  return (
    <div className="space-y-8">
      {!salesEnabled && <p className="rounded-xl border border-dashed border-line-strong bg-subtle p-5 text-sm text-muted">Продажбата на реклама още не е открита. Можеш да разгледаш позициите; поръчка ще бъде възможна след откриването ѝ.</p>}

      <form onSubmit={submit} className="space-y-8 rounded-xl border border-line bg-white p-6">
        <section aria-labelledby="s1"><h2 id="s1" className="text-base font-semibold text-ink">1. Какво рекламираш?</h2>
          <div role="radiogroup" className="mt-3 grid gap-3 sm:grid-cols-3">
            {(Object.keys(KIND_INFO) as AdKind[]).map(k => { const I = KIND_INFO[k].icon; return (
              <button type="button" key={k} role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
                className={`rounded-xl border p-4 text-left transition-colors ${kind === k ? 'border-ink ring-1 ring-ink' : 'border-line hover:border-line-strong'}`}>
                <I size={18} aria-hidden="true" className="text-ink" /><span className="mt-2 block text-sm font-semibold text-ink">{AD_KIND_LABELS[k]}</span>
                <span className="mt-1 block text-xs text-muted">{KIND_INFO[k].text}</span></button>) })}
          </div>
          {kind === 'listing' && <div className="mt-4 max-w-md"><Field label="Обява" required hint={listings.length ? undefined : 'Нямаш активни обяви за промотиране.'}>{f => (
            <Select {...f} value={listingId} onChange={e => setListingId(e.target.value)}>{listings.map(l => <option key={l.id} value={l.id}>{l.title}</option>)}</Select>)}</Field></div>}
          {kind === 'banner' && <div className="mt-4 grid max-w-2xl gap-4 sm:grid-cols-2">
            <Field label="Заглавие" required>{f => <Input {...f} value={title} maxLength={80} onChange={e => setTitle(e.target.value)} />}</Field>
            <Field label="Връзка (https://…)" required hint="Накъде води банерът. Проверява се при одобрението.">{f => <Input {...f} value={url} maxLength={500} placeholder="https://" onChange={e => setUrl(e.target.value)} />}</Field>
            <Field label="Изображение" required hint={AD_RECOMMENDED_SIZE + (placement?.key === 'catalog_banner' ? ' · за каталога: 1200×300 px' : '')}>{f => (
              <Input {...f} type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { const x = e.target.files?.[0] ?? null; setFile(x && x.size <= AD_IMAGE_MAX_BYTES ? x : null); setFileUrl(x && x.size <= AD_IMAGE_MAX_BYTES ? URL.createObjectURL(x) : null); if (x && x.size > AD_IMAGE_MAX_BYTES) setError('Изображението е над 1 MB.') }} />)}</Field>
            <Field label="Описание за незрящи (по желание)">{f => <Input {...f} value={alt} maxLength={140} onChange={e => setAlt(e.target.value)} />}</Field>
          </div>}
        </section>

        <section aria-labelledby="s2"><h2 id="s2" className="text-base font-semibold text-ink">2. Къде да се показва?</h2>
          <div role="radiogroup" className="mt-3 grid gap-3 sm:grid-cols-2">
            {options.map(p => { const a = avail[p.key]; const taken = p.buyable && a?.ok === false; return (
              <button type="button" key={p.key} role="radio" aria-checked={slot === p.key} disabled={!p.buyable && salesEnabled} onClick={() => setSlotChoice(p.key)}
                className={`rounded-xl border p-4 text-left transition-colors disabled:opacity-60 ${slot === p.key ? 'border-ink ring-1 ring-ink' : 'border-line hover:border-line-strong'}`}>
                <span className="flex items-start justify-between gap-2"><span className="text-sm font-semibold text-ink">{p.label}</span>
                  <span className="shrink-0 text-sm font-medium text-ink">{p.price_per_day_cents != null ? `${formatEur(p.price_per_day_cents)} / ден` : 'Цената предстои'}</span></span>
                <span className="mt-1 block text-xs text-muted">{p.description}</span>
                <span className="mt-2 block text-xs">{!p.buyable ? <span className="text-muted">Още не се предлага</span> : taken ? <span className="text-danger">Заето за тези дати</span> : a ? <span className="text-success">Свободно ({a.free} от {a.capacity})</span> : <span className="text-muted">Избери дати</span>}</span>
              </button>) })}
          </div>
        </section>

        <section aria-labelledby="s3"><h2 id="s3" className="text-base font-semibold text-ink">3. Кога и за колко време?</h2>
          <div className="mt-3 grid max-w-xl gap-4 sm:grid-cols-2">
            <Field label="Начало (от 00:00 ч.)" required hint={`От утре до ${maxAhead} дни напред.`}>{f => <Input {...f} type="date" value={start} min={tomorrow()} onChange={e => setStart(e.target.value)} />}</Field>
            <Field label="Продължителност (дни)" required hint={placement ? `От ${placement.min_days} до ${placement.max_days} дни.` : undefined}>{f => (
              <Input {...f} type="number" value={days} min={placement?.min_days ?? 1} max={placement?.max_days ?? 365} onChange={e => setDays(Number(e.target.value))} />)}</Field>
          </div>
          <p className="mt-4 text-sm text-ink" aria-live="polite">{total != null
            ? <>Общо: <strong className="text-base">{formatEur(total)}</strong> <span className="text-muted">({days} × {formatEur(perDay!)}) · до {day(new Date(new Date(start).getTime() + days * 86400000).toISOString())}</span></>
            : <span className="text-muted">Цената ще се покаже, когато позицията бъде обявена за продажба.</span>}</p>
        </section>

        <section aria-labelledby="s4"><h2 id="s4" className="text-base font-semibold text-ink">4. Така ще изглежда</h2>
          <div className="mt-3 rounded-xl border border-dashed border-line-strong bg-subtle p-4">
            <div className="pointer-events-none mx-auto max-w-sm select-none" aria-hidden="true">
              {kind === 'listing' && listing && <SponsoredFrame campaignId="preview" preview><ListingCard listing={listing} list="marketplace" index={0} /></SponsoredFrame>}
              {kind === 'shop' && <SponsoredFrame campaignId="preview" preview><ShopPromoCard shop={shop} /></SponsoredFrame>}
              {kind === 'banner' && (banner ? <AdSlot ad={banner} preview wide={placement?.key === 'catalog_banner'} /> : <p className="py-8 text-center text-sm text-muted">Качи изображение, за да видиш банера.</p>)}
              {kind === 'listing' && !listing && <p className="py-8 text-center text-sm text-muted">Избери обява.</p>}
            </div>
            <p className="mt-3 text-center text-xs text-muted">Всяка реклама е ясно означена с „Реклама“. Това е визуализация — не се брои и не води никъде.</p>
          </div>
        </section>

        {error && <p role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p>}
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" disabled={!ready || busy}>{busy ? 'Изпращане…' : 'Изпрати за одобрение'}</Button>
          <p className="text-xs text-muted">Нищо не се плаща сега. След одобрение получаваш връзка за плащане; резервацията на позицията се пази 48 часа.</p>
        </div>
      </form>

      <CampaignList rows={rows} placements={placements} />
    </div>
  )
}

function CampaignList({ rows, placements }: { rows: SellerCampaignRow[]; placements: Placement[] }) {
  const router = useRouter()
  const [busy, setBusy] = useState(''); const [error, setError] = useState('')
  const label = (slot: string) => placements.find(p => p.key === slot)?.label ?? slot
  async function act(id: string, action: 'submit' | 'cancel' | 'pay') {
    setBusy(id + action); setError('')
    const res = action === 'pay'
      ? await fetch(`/api/seller/ads/${id}/checkout`, { method: 'POST' })
      : await fetch(`/api/seller/ads/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) })
    const data = await res.json().catch(() => null)
    setBusy('')
    if (!res.ok) { setError(data?.error ?? 'Действието не беше изпълнено.'); return }
    if (action === 'pay' && data?.url) { window.location.assign(data.url); return }
    router.refresh()
  }
  return (
    <section aria-labelledby="hist" className="rounded-xl border border-line bg-white p-6">
      <h2 id="hist" className="text-base font-semibold text-ink">Моите кампании</h2>
      {error && <p role="alert" className="mt-3 rounded-lg border border-danger/20 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p>}
      {rows.length === 0 ? <p className="mt-3 text-sm text-muted">Още нямаш кампании.</p> : (
        <ul className="mt-4 divide-y divide-line">
          {rows.map(r => (
            <li key={r.id} className="py-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0"><p className="truncate text-sm font-semibold text-ink">{r.title}</p>
                  <p className="mt-0.5 text-xs text-muted">{AD_KIND_LABELS[r.kind]} · {label(r.slot)} · {day(r.starts_at)} → {day(r.ends_at)}{r.days ? ` (${r.days} дни)` : ''}{r.amount_cents ? ` · ${formatEur(r.amount_cents)}` : ''}</p></div>
                <Badge variant={STATUS_VARIANT[r.status]}>{AD_CAMPAIGN_STATUS_LABELS[r.status]}</Badge>
              </div>
              {r.review_note && <p className="mt-2 rounded-lg bg-subtle px-3 py-2 text-sm text-muted">Бележка от екипа: {r.review_note}</p>}
              {r.refund_needed && <p className="mt-2 text-sm text-danger">Плащането е получено, но кампанията не може да стартира. Екипът ще върне сумата.</p>}
              {['scheduled', 'active', 'paused', 'ended'].includes(r.status) && <p className="mt-2 text-xs text-muted">Показвания: <strong className="text-ink">{r.impressions}</strong> · Кликове: <strong className="text-ink">{r.clicks}</strong> · CTR: <strong className="text-ink">{ctr(r.impressions, r.clicks)}%</strong></p>}
              {AD_SELLER_ACTIONS[r.status].length > 0 && <div className="mt-3 flex flex-wrap gap-2">
                {AD_SELLER_ACTIONS[r.status].includes('pay') && <Button size="sm" disabled={busy !== ''} onClick={() => act(r.id, 'pay')}>Плати {r.amount_cents ? formatEur(r.amount_cents) : ''}</Button>}
                {AD_SELLER_ACTIONS[r.status].includes('submit') && <Button size="sm" variant="secondary" disabled={busy !== ''} onClick={() => act(r.id, 'submit')}>Изпрати отново</Button>}
                {AD_SELLER_ACTIONS[r.status].includes('cancel') && <Button size="sm" variant="ghost" disabled={busy !== ''} onClick={() => act(r.id, 'cancel')}>Откажи</Button>}
              </div>}
            </li>))}
        </ul>)}
    </section>
  )
}
