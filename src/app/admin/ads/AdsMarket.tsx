'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Badge, type BadgeVariant } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { AD_CAMPAIGN_STATUS_LABELS, AD_KIND_LABELS, ctr, formatEur, type AdCampaignStatus, type AdKind, type AdPlacement } from '@/lib/ads'

export interface MarketRow {
  id: string; kind: AdKind; slot: string; title: string; status: AdCampaignStatus; starts_at: string; ends_at: string; days: number | null
  amount_cents: number | null; shop_name: string | null; target_url: string | null; image_url: string | null; listing_title: string | null
  review_note: string | null; refund_needed: boolean; paid_at: string | null; impressions: number; clicks: number
  history: { action: string; at: string; note: string | null }[]
}
export interface MarketSettings { sales_enabled: boolean; max_ahead_days: number; max_open_per_owner: number }

const VARIANT: Record<AdCampaignStatus, BadgeVariant> = { draft: 'muted', pending_review: 'warning', rejected: 'danger', approved: 'info', scheduled: 'success', active: 'success', paused: 'warning', ended: 'neutral', canceled: 'neutral' }
const dt = (iso: string) => new Date(iso).toLocaleDateString('bg-BG')
const eurToCents = (v: string) => { const n = Number(v.replace(',', '.')); return Number.isFinite(n) && v.trim() !== '' ? Math.round(n * 100) : null }

/** 005J admin: sales switch and prices (super admin), moderation queue, paid campaigns with statistics, manual refunds. Prices stay unpublished until the owner approves them. */
export function AdsMarket({ placements, settings, rows, superAdmin }: { placements: AdPlacement[]; settings: MarketSettings; rows: MarketRow[]; superAdmin: boolean }) {
  const router = useRouter()
  const [error, setError] = useState(''); const [busy, setBusy] = useState('')

  async function call(url: string, method: string, body: object, key: string) {
    setBusy(key); setError('')
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    setBusy('')
    if (!res.ok) { setError((await res.json().catch(() => null))?.error ?? 'Действието не беше изпълнено.'); return false }
    router.refresh(); return true
  }
  const act = (id: string, action: string, note?: string) => call('/api/admin/ads/review', 'POST', { id, action, note }, id + action)
  const reject = (id: string) => { const note = window.prompt('Причина за отхвърляне (ще я види производителят):'); if (note?.trim()) void act(id, 'reject', note.trim()) }
  const patchPlacement = (key: string, body: object) => call('/api/admin/ads/placements', 'PATCH', { key, ...body }, key)
  const patchSettings = (s: object) => call('/api/admin/ads/placements', 'PATCH', { settings: s }, 'settings')

  const pending = rows.filter(r => r.status === 'pending_review')
  const refunds = rows.filter(r => r.refund_needed)
  const label = (slot: string) => placements.find(p => p.key === slot)?.label ?? slot
  const published = placements.filter(p => p.price_published).length

  return (
    <div className="space-y-8">
      {error && <p role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p>}

      <section aria-labelledby="mk-set" className="rounded-xl border border-line bg-white p-6">
        <h2 id="mk-set" className="text-base font-semibold text-ink">Продажба на реклама</h2>
        <p className="mt-1 text-sm text-muted">Производителите могат да поръчват само докато продажбата е включена и цената на позицията е публикувана. Цените, които въвеждаш, не са окончателни до одобрение от собственика.</p>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <Badge variant={settings.sales_enabled ? 'success' : 'muted'}>{settings.sales_enabled ? 'Включена' : 'Изключена'}</Badge>
          <span className="text-sm text-muted">Публикувани цени: {published} от {placements.length}</span>
          {superAdmin && <Button size="sm" variant="secondary" loading={busy === 'settings'}
            onClick={() => { if (!settings.sales_enabled && !window.confirm('Да се отвори ли продажбата на реклама? Производителите ще виждат публикуваните цени.')) return; void patchSettings({ sales_enabled: !settings.sales_enabled }) }}>
            {settings.sales_enabled ? 'Изключи продажбата' : 'Включи продажбата'}</Button>}
        </div>
      </section>

      <section aria-labelledby="mk-pl" className="rounded-xl border border-line bg-white p-6">
        <h2 id="mk-pl" className="text-base font-semibold text-ink">Позиции, капацитет и цени</h2>
        <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm">
          <thead className="text-xs text-muted"><tr><th className="py-2 pr-3 font-medium">Позиция</th><th className="pr-3 font-medium">Вид</th><th className="pr-3 font-medium">Капацитет</th><th className="pr-3 font-medium">Дни (мин–макс)</th><th className="pr-3 font-medium">Цена на ден (EUR)</th><th className="font-medium">Състояние</th></tr></thead>
          <tbody className="divide-y divide-line">{placements.map(p => <PlacementRow key={p.key} p={p} editable={superAdmin} busy={busy === p.key} onSave={body => patchPlacement(p.key, body)} />)}</tbody>
        </table></div>
        {!superAdmin && <p className="mt-3 text-xs text-muted">Цените и капацитетът се променят само от главен администратор.</p>}
      </section>

      <section aria-labelledby="mk-q">
        <h2 id="mk-q" className="mb-3 text-base font-semibold text-ink">За одобрение ({pending.length})</h2>
        {pending.length === 0 ? <p className="rounded-xl border border-line bg-white p-5 text-sm text-muted">Няма кампании, които чакат одобрение.</p> : (
          <ul className="space-y-3">{pending.map(r => (
            <li key={r.id} className="rounded-xl border border-line bg-white p-5">
              <p className="font-medium text-ink">{r.title} <span className="text-sm font-normal text-muted">· {r.shop_name ?? 'магазин'} · {AD_KIND_LABELS[r.kind]}</span></p>
              <p className="mt-1 text-xs text-muted">{label(r.slot)} · {dt(r.starts_at)} → {dt(r.ends_at)} ({r.days} дни) · {r.amount_cents ? formatEur(r.amount_cents) : '—'}{r.listing_title ? ` · обява: ${r.listing_title}` : ''}</p>
              {r.target_url && <p className="mt-1 truncate text-xs text-muted">Връзка: <a href={r.target_url} target="_blank" rel="noopener noreferrer nofollow" className="underline">{r.target_url}</a></p>}
              {/* eslint-disable-next-line @next/next/no-img-element -- admin moderation preview of an uploaded file */}
              {r.image_url && <img src={r.image_url} alt="Изображение на банера" className="mt-3 max-h-40 rounded-lg border border-line" />}
              <div className="mt-3 flex gap-2"><Button size="sm" loading={busy === r.id + 'approve'} onClick={() => act(r.id, 'approve')}>Одобри</Button><Button size="sm" variant="secondary" onClick={() => reject(r.id)}>Отхвърли</Button></div>
            </li>))}</ul>)}
      </section>

      {refunds.length > 0 && <section aria-labelledby="mk-r" className="rounded-xl border border-danger/30 bg-white p-6">
        <h2 id="mk-r" className="text-base font-semibold text-danger">Чакат ръчно връщане на сума ({refunds.length})</h2>
        <p className="mt-1 text-sm text-muted">Платени кампании, които не могат да стартират. Върни сумата от Stripe Dashboard и отбележи тук.</p>
        <ul className="mt-3 divide-y divide-line">{refunds.map(r => <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
          <span><strong className="text-ink">{r.title}</strong> · {r.shop_name} · {r.amount_cents ? formatEur(r.amount_cents) : ''}</span>
          <Button size="sm" variant="secondary" loading={busy === r.id + 'refund_done'} onClick={() => act(r.id, 'refund_done', 'Сумата е върната от Stripe')}>Върнато</Button></li>)}</ul>
      </section>}

      <section aria-labelledby="mk-all">
        <h2 id="mk-all" className="mb-3 text-base font-semibold text-ink">Кампании на производители ({rows.length})</h2>
        {rows.length === 0 ? <p className="rounded-xl border border-line bg-white p-5 text-sm text-muted">Още няма кампании.</p> : (
          <ul className="space-y-3">{rows.map(r => (
            <li key={r.id} className="rounded-xl border border-line bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0"><p className="font-medium text-ink">{r.title} <span className="text-sm font-normal text-muted">· {r.shop_name ?? '—'}</span></p>
                  <p className="mt-1 text-xs text-muted">{AD_KIND_LABELS[r.kind]} · {label(r.slot)} · {dt(r.starts_at)} → {dt(r.ends_at)}{r.amount_cents ? ` · ${formatEur(r.amount_cents)}` : ''}{r.paid_at ? ' · платена' : ''}</p></div>
                <Badge variant={VARIANT[r.status]}>{AD_CAMPAIGN_STATUS_LABELS[r.status]}</Badge>
              </div>
              <dl className="mt-3 flex gap-6 text-sm"><div><dt className="text-xs text-muted">Импресии</dt><dd className="tabular-nums text-ink">{r.impressions}</dd></div>
                <div><dt className="text-xs text-muted">Кликове</dt><dd className="tabular-nums text-ink">{r.clicks}</dd></div>
                <div><dt className="text-xs text-muted">CTR</dt><dd className="tabular-nums text-ink">{r.impressions > 0 ? ctr(r.impressions, r.clicks) + '%' : '—'}</dd></div></dl>
              {r.review_note && <p className="mt-2 text-xs text-muted">Бележка: {r.review_note}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                {['active', 'scheduled'].includes(r.status) && <Button size="sm" variant="secondary" onClick={() => act(r.id, 'pause')}>Паузирай</Button>}
                {r.status === 'paused' && <Button size="sm" variant="secondary" onClick={() => act(r.id, 'resume')}>Поднови</Button>}
                {['active', 'scheduled', 'paused'].includes(r.status) && <Button size="sm" variant="ghost" onClick={() => { if (window.confirm('Да се прекрати ли кампанията? Сумата не се връща автоматично.')) void act(r.id, 'end') }}>Прекрати</Button>}
              </div>
              {r.history.length > 0 && <details className="mt-3 text-xs text-muted"><summary className="cursor-pointer">История ({r.history.length})</summary>
                <ul className="mt-2 space-y-1">{r.history.map((h, i) => <li key={i}>{new Date(h.at).toLocaleString('bg-BG')} · {h.action}{h.note ? ` — ${h.note}` : ''}</li>)}</ul></details>}
            </li>))}</ul>)}
      </section>
    </div>
  )
}

function PlacementRow({ p, editable, busy, onSave }: { p: AdPlacement; editable: boolean; busy: boolean; onSave: (body: object) => Promise<boolean> }) {
  const [price, setPrice] = useState(p.price_per_day_cents != null ? (p.price_per_day_cents / 100).toFixed(2) : '')
  const [cap, setCap] = useState(String(p.capacity)); const [min, setMin] = useState(String(p.min_days)); const [max, setMax] = useState(String(p.max_days))
  const input = 'h-9 w-20 rounded-lg border border-line-strong bg-white px-2 text-sm text-ink disabled:bg-subtle'
  const cents = eurToCents(price)
  const dirty = cents !== p.price_per_day_cents || Number(cap) !== p.capacity || Number(min) !== p.min_days || Number(max) !== p.max_days
  return (
    <tr className="align-top">
      <td className="py-3 pr-3"><span className="font-medium text-ink">{p.label}</span><span className="block text-xs text-muted">{p.key}</span></td>
      <td className="pr-3 text-muted">{AD_KIND_LABELS[p.kind]}</td>
      <td className="pr-3"><input aria-label={`Капацитет ${p.label}`} className={input} inputMode="numeric" value={cap} disabled={!editable} onChange={e => setCap(e.target.value)} /></td>
      <td className="pr-3"><span className="flex items-center gap-1"><input aria-label={`Минимум дни ${p.label}`} className={input} inputMode="numeric" value={min} disabled={!editable} onChange={e => setMin(e.target.value)} />–<input aria-label={`Максимум дни ${p.label}`} className={input} inputMode="numeric" value={max} disabled={!editable} onChange={e => setMax(e.target.value)} /></span></td>
      <td className="pr-3"><input aria-label={`Цена на ден ${p.label}`} className={input} inputMode="decimal" placeholder="—" value={price} disabled={!editable} onChange={e => setPrice(e.target.value)} /></td>
      <td><div className="flex flex-wrap items-center gap-2">
        <Badge variant={p.price_published ? 'success' : 'muted'}>{p.price_published ? 'Цена публикувана' : 'Непубликувана'}</Badge>
        {editable && <>
          <Button size="sm" variant="secondary" disabled={!dirty || busy || (price.trim() !== '' && cents === null)} onClick={() => void onSave({ price_per_day_cents: price.trim() === '' ? null : cents, capacity: Number(cap), min_days: Number(min), max_days: Number(max) })}>Запази</Button>
          <Button size="sm" variant="ghost" disabled={busy || p.price_per_day_cents == null} onClick={() => { if (p.price_published || window.confirm(`Да се публикува ли цена ${formatEur(p.price_per_day_cents!)} / ден за „${p.label}“? Само след одобрение от собственика.`)) void onSave({ price_published: !p.price_published }) }}>{p.price_published ? 'Скрий цената' : 'Публикувай'}</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void onSave({ enabled: !p.enabled })}>{p.enabled ? 'Изключи' : 'Включи'}</Button></>}
      </div></td>
    </tr>
  )
}
