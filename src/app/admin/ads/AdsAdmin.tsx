'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { AdSlot } from '@/components/ads/AdSlot'
import { Field, Input, Select } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { AD_SLOTS, AD_SLOT_LABELS, AD_RECOMMENDED_SIZE, type AdSlot as Slot, type AdStatus } from '@/lib/ads'

export interface AdRow {
  id: string; title: string; advertiser: string; slot: Slot; image_url: string; image_alt: string; target_url: string
  status: AdStatus; starts_at: string; ends_at: string; shop_name: string | null; impressions: number; clicks: number
}

const STATUS_LABELS: Record<AdStatus, string> = { draft: 'Чернова', active: 'Активна', paused: 'Паузирана', ended: 'Приключена' }
const toLocal = (iso: string) => iso.slice(0, 16)

export function AdsAdmin({ rows, shops }: { rows: AdRow[]; shops: { id: string; name: string }[] }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<AdRow | null>(null)
  const [localPreview, setLocalPreview] = useState<string | null>(null)

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget // React clears currentTarget after the first await
    setBusy(true); setError('')
    const fd = new FormData(form)
    for (const key of ['starts_at', 'ends_at']) { const v = String(fd.get(key) ?? ''); if (v) fd.set(key, new Date(v).toISOString()) }
    const res = await fetch('/api/admin/ads', { method: 'POST', body: fd })
    setBusy(false)
    if (!res.ok) { setError((await res.json().catch(() => null))?.error ?? 'Кампанията не беше записана.'); return }
    form.reset(); setLocalPreview(null); router.refresh()
  }

  async function patch(id: string, body: Record<string, string>) {
    setError('')
    const res = await fetch(`/api/admin/ads/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (!res.ok) { setError((await res.json().catch(() => null))?.error ?? 'Промяната не беше записана.'); return }
    router.refresh()
  }

  const now = new Date().toISOString()
  return (
    <div className="space-y-8">
      {error && <p role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p>}

      <section aria-labelledby="new-ad" className="rounded-xl border border-line bg-white p-6">
        <h2 id="new-ad" className="text-base font-semibold text-ink">Нова кампания</h2>
        <p className="mt-1 text-sm text-muted">Изображение: {AD_RECOMMENDED_SIZE}. Целеви адрес: само https към обществен домейн. Не се допуска HTML или скрипт.</p>
        <form onSubmit={create} className="mt-5 grid gap-4 md:grid-cols-2">
          <Field label="Заглавие" required>{f => <Input {...f} name="title" required minLength={3} maxLength={80} />}</Field>
          <Field label="Рекламодател" required>{f => <Input {...f} name="advertiser" required minLength={2} maxLength={80} />}</Field>
          <Field label="Целеви адрес (https://…)" required>{f => <Input {...f} name="target_url" type="url" required maxLength={500} placeholder="https://" />}</Field>
          <Field label="Позиция" required>{f => <Select {...f} name="slot" defaultValue="home_left">{AD_SLOTS.map(s => <option key={s} value={s}>{AD_SLOT_LABELS[s]}</option>)}</Select>}</Field>
          <Field label="Начало" required>{f => <Input {...f} name="starts_at" type="datetime-local" required />}</Field>
          <Field label="Край" required>{f => <Input {...f} name="ends_at" type="datetime-local" required />}</Field>
          <Field label="Статус">{f => <Select {...f} name="status" defaultValue="draft"><option value="draft">Чернова</option><option value="active">Активна</option></Select>}</Field>
          <Field label="Магазин (по избор)">{f => <Select {...f} name="shop_id" defaultValue=""><option value="">— без връзка —</option>{shops.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>}</Field>
          <Field label="Алтернативен текст на изображението">{f => <Input {...f} name="image_alt" maxLength={140} />}</Field>
          <Field label="Изображение" required>{f => <input {...f} name="image" type="file" accept="image/png,image/jpeg,image/webp" required
            onChange={e => { const file = e.target.files?.[0]; setLocalPreview(file ? URL.createObjectURL(file) : null) }}
            className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border file:border-line file:bg-white file:px-3 file:py-2 file:text-sm file:text-ink" />}</Field>
          {localPreview && (
            <div className="md:col-span-2">
              <p className="mb-2 text-xs text-muted">Преглед (1:2 рамка, както на сайта)</p>
              {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
              <span className="relative block aspect-[1/2] w-40 overflow-hidden rounded-xl border border-line bg-subtle"><img src={localPreview} alt="Преглед" className="size-full object-cover" /></span>
            </div>
          )}
          <div className="md:col-span-2"><Button type="submit" loading={busy}>Създай кампания</Button></div>
        </form>
      </section>

      <section aria-labelledby="ad-list">
        <h2 id="ad-list" className="mb-3 text-base font-semibold text-ink">Кампании ({rows.length})</h2>
        {rows.length === 0 ? <p className="rounded-xl border border-line bg-white p-6 text-sm text-muted">Още няма кампании. Докато няма активна, на началната страница не се показва нищо.</p> : (
          <ul className="space-y-3">
            {rows.map(r => {
              const live = r.status === 'active' && r.starts_at <= now && r.ends_at > now
              const ctr = r.impressions > 0 ? `${((r.clicks / r.impressions) * 100).toFixed(1)}%` : '—'
              return (
                <li key={r.id} className="rounded-xl border border-line bg-white p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-ink">{r.title} <span className="text-sm font-normal text-muted">· {r.advertiser}{r.shop_name ? ` · магазин ${r.shop_name}` : ''}</span></p>
                      <p className="mt-1 text-xs text-muted">{AD_SLOT_LABELS[r.slot]} · {new Date(r.starts_at).toLocaleString('bg-BG')} → {new Date(r.ends_at).toLocaleString('bg-BG')}</p>
                      <p className="mt-1 truncate text-xs text-muted">{r.target_url}</p>
                    </div>
                    <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${live ? 'bg-success-soft text-success' : 'bg-subtle text-muted'}`}>{live ? 'Показва се' : STATUS_LABELS[r.status]}</span>
                  </div>
                  <dl className="mt-3 flex gap-6 text-sm"><div><dt className="text-xs text-muted">Импресии</dt><dd className="tabular-nums text-ink">{r.impressions}</dd></div>
                    <div><dt className="text-xs text-muted">Кликове</dt><dd className="tabular-nums text-ink">{r.clicks}</dd></div>
                    <div><dt className="text-xs text-muted">CTR</dt><dd className="tabular-nums text-ink">{ctr}</dd></div></dl>
                  <div className="mt-3 flex flex-wrap gap-2 text-sm">
                    <button type="button" className="rounded-lg border border-line px-3 py-1.5 hover:bg-subtle" onClick={() => setPreview(preview?.id === r.id ? null : r)}>Преглед</button>
                    {r.status !== 'active' && r.status !== 'ended' && <button type="button" className="rounded-lg border border-line px-3 py-1.5 hover:bg-subtle" onClick={() => patch(r.id, { status: 'active' })}>Активирай</button>}
                    {r.status === 'active' && <button type="button" className="rounded-lg border border-line px-3 py-1.5 hover:bg-subtle" onClick={() => patch(r.id, { status: 'paused' })}>Паузирай</button>}
                    {r.status !== 'ended' && <button type="button" className="rounded-lg border border-line px-3 py-1.5 hover:bg-subtle" onClick={() => patch(r.id, { status: 'ended' })}>Приключи</button>}
                    <label className="flex items-center gap-1.5 text-xs text-muted">Край
                      <input type="datetime-local" defaultValue={toLocal(r.ends_at)} className="rounded-lg border border-line px-2 py-1 text-ink"
                        onBlur={e => { if (e.target.value && e.target.value !== toLocal(r.ends_at)) patch(r.id, { starts_at: r.starts_at, ends_at: new Date(e.target.value).toISOString() }) }} />
                    </label>
                  </div>
                  {preview?.id === r.id && <div className="mt-4 w-48"><AdSlot preview ad={{ id: r.id, title: r.title, advertiser: r.advertiser, slot: r.slot, image_url: r.image_url, image_alt: r.image_alt, target_url: r.target_url }} /></div>}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
