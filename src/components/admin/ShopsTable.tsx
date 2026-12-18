'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'

export interface AdminShopRow {
  id: string
  name: string
  slug: string
  city: string | null
  is_active: boolean
  plan_id: string
  billing_interval: 'monthly' | 'yearly' | null
  stripe_subscription_id: string | null
  plan_starts_at: string | null
  plan_expires_at: string | null
  total_sales: number
  review_count: number
  rating: number
  verified_at: string | null
  top_at: string | null
  connect_verified: boolean
  created_at: string
  owner_email: string | null
}

export interface AdminPlanOption {
  id: string
  name: string
}

export function ShopsTable({ shops, plans, isSuperAdmin }: {
  shops: AdminShopRow[]; plans: AdminPlanOption[]; isSuperAdmin: boolean
}) {
  const router = useRouter()
  const [loadingId, setLoadingId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState({ plan_id: 'free', starts_at: '', expires_at: '' })
  const [error, setError] = useState('')
  const [badgeMsg, setBadgeMsg] = useState<{ ok: boolean; text: string } | null>(null)

  async function setBadge(id: string, badge: 'verified' | 'top', value: boolean, shopName: string) {
    setLoadingId(id + badge)
    setBadgeMsg(null)
    const label = badge === 'top' ? '„Топ производител“' : '„Проверен производител“'
    try {
      const res = await fetch(`/api/admin/shops/${id}/badges`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ badge, value }),
      })
      if (!res.ok) {
        const msg = (await res.json().catch(() => null))?.error ?? 'Баджът не беше записан.'
        setBadgeMsg({ ok: false, text: `${shopName}: ${msg}` })
        return
      }
      setBadgeMsg({ ok: true, text: value ? `${shopName}: баджът ${label} е присъден.` : `${shopName}: баджът ${label} е премахнат.` })
      router.refresh()
    } catch {
      setBadgeMsg({ ok: false, text: `${shopName}: няма връзка със сървъра. Баджът не беше записан.` })
    } finally {
      setLoadingId(null)
    }
  }

  const toDateInput = (iso: string | null) => (iso ? iso.slice(0, 10) : '')
  const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('bg-BG') : '—')

  function startEdit(shop: AdminShopRow) {
    setError('')
    setEditingId(shop.id)
    setDraft({
      plan_id: shop.plan_id,
      starts_at: toDateInput(shop.plan_starts_at) || new Date().toISOString().slice(0, 10),
      expires_at: toDateInput(shop.plan_expires_at),
    })
  }

  async function savePlan(shopId: string) {
    setError('')
    setLoadingId(shopId)
    const res = await fetch(`/api/admin/shops/${shopId}/plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        plan_id: draft.plan_id,
        starts_at: draft.starts_at || null,
        expires_at: draft.expires_at || null,
      }),
    })
    setLoadingId(null)
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      setError(data.error || 'Грешка при запис.')
      return
    }
    setEditingId(null)
    router.refresh()
  }

  // ── Масов избор ──
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulk, setBulk] = useState({ plan_id: 'free', starts_at: new Date().toISOString().slice(0, 10), expires_at: '' })
  const [bulkLoading, setBulkLoading] = useState(false)
  const [bulkMsg, setBulkMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const allSelected = shops.length > 0 && selected.size === shops.length
  const toggleOne = (id: string) =>
    setSelected(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(shops.map(s => s.id)))

  async function applyBulk() {
    setBulkMsg(null)
    const planName = plans.find(p => p.id === bulk.plan_id)?.name ?? bulk.plan_id
    const period = bulk.plan_id === 'free' ? '' : ` до ${bulk.expires_at || '?'}`
    if (!confirm(`Да зададя план „${planName}“${period} на ${selected.size} магазина? На всеки собственик ще се прати имейл.`)) return

    setBulkLoading(true)
    const res = await fetch('/api/admin/shops/bulk-plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shop_ids: [...selected],
        plan_id: bulk.plan_id,
        starts_at: bulk.starts_at || null,
        expires_at: bulk.expires_at || null,
      }),
    })
    const data = await res.json().catch(() => ({}))
    setBulkLoading(false)
    if (!res.ok) { setBulkMsg({ ok: false, text: data.error || 'Грешка при запис.' }); return }
    setBulkMsg({
      ok: true,
      text: `Обновени: ${data.updated}${data.skipped ? ` · пропуснати (платен Stripe абонамент): ${data.skipped}` : ''}${data.hidden ? ` · скрити обяви: ${data.hidden}` : ''}`,
    })
    setSelected(new Set())
    router.refresh()
  }

  return (
    <>
    {badgeMsg && (
      <p role={badgeMsg.ok ? 'status' : 'alert'} aria-live="polite"
        className={`mb-4 rounded-xl border px-4 py-3 text-sm ${badgeMsg.ok ? 'border-success/30 bg-success-soft text-success' : 'border-danger/30 bg-danger-soft text-danger'}`}>
        {badgeMsg.text}
      </p>
    )}
    {isSuperAdmin && (selected.size > 0 || bulkMsg) && (
      <div className="rounded-2xl border p-4 mb-4 space-y-3 bg-white border-gold">
        {selected.size > 0 && (
          <>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <p className="text-sm font-bold">Избрани: {selected.size} магазина</p>
              <button onClick={() => setSelected(new Set())} className="text-xs text-muted hover:text-ink">
                Изчисти избора
              </button>
            </div>
            <div className="flex items-end gap-3 flex-wrap">
              <label className="text-xs text-muted">
                <span className="block mb-1">План</span>
                <select value={bulk.plan_id} onChange={e => setBulk(b => ({ ...b, plan_id: e.target.value }))}
                  className="text-xs px-2 py-1.5 rounded-lg outline-none bg-subtle border border-line text-ink">
                  {plans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              {bulk.plan_id !== 'free' && (
                <>
                  <label className="text-xs text-muted">
                    <span className="block mb-1">От</span>
                    <input type="date" value={bulk.starts_at}
                      onChange={e => setBulk(b => ({ ...b, starts_at: e.target.value }))}
                      className="text-xs px-2 py-1 rounded-lg outline-none bg-subtle border border-line text-ink" />
                  </label>
                  <label className="text-xs text-muted">
                    <span className="block mb-1">До</span>
                    <input type="date" value={bulk.expires_at}
                      onChange={e => setBulk(b => ({ ...b, expires_at: e.target.value }))}
                      className="text-xs px-2 py-1 rounded-lg outline-none bg-subtle border border-line text-ink" />
                  </label>
                </>
              )}
              <button onClick={applyBulk} disabled={bulkLoading}
                className="text-sm font-bold px-4 py-2 rounded-xl"
                style={{ background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', opacity: bulkLoading ? 0.6 : 1 }}>
                {bulkLoading ? 'Прилагане...' : `Приложи на ${selected.size}`}
              </button>
            </div>
          </>
        )}
        {bulkMsg && (
          <p className="text-xs rounded-lg px-3 py-2"
            style={{ background: bulkMsg.ok ? 'rgba(34,197,94,0.1)' : 'rgba(239,68,68,0.08)', color: bulkMsg.ok ? 'var(--green)' : 'var(--danger)' }}>
            {bulkMsg.text}
          </p>
        )}
      </div>
    )}
    <div className="overflow-hidden rounded-xl border border-line bg-white">
      {isSuperAdmin && <label className="flex items-center gap-2 border-b border-line px-4 py-3 text-sm md:hidden">
        <input type="checkbox" checked={allSelected} onChange={toggleAll} className="accent-gold" /> Маркирай всички
      </label>}
      <div className="overflow-x-auto">
        <table className="responsive-record-table w-full text-sm">
          <thead>
            <tr className="border-b border-line last:border-0">
              {isSuperAdmin && (
                <th className="px-4 py-3 w-8">
                  <input type="checkbox" checked={allSelected} onChange={toggleAll} className="accent-orange-500"
                    title="Маркирай всички" />
                </th>
              )}
              {['Магазин', 'Собственик', 'План', 'Град', 'Статус', ''].map(h => (
                <th key={h} className="px-4 py-3 text-left text-xs font-medium tracking-wide text-muted uppercase">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shops.map(shop => (
              <tr key={shop.id} style={{ borderBottom: '1px solid var(--border)', background: selected.has(shop.id) ? 'rgba(122,90,30,0.05)' : undefined }}>
                {isSuperAdmin && (
                  <td data-label="Избор" className="px-4 py-3">
                    <input type="checkbox" checked={selected.has(shop.id)} onChange={() => toggleOne(shop.id)}
                      className="accent-orange-500" />
                  </td>
                )}
                <td data-label="Магазин" className="px-4 py-3 font-semibold">{shop.name}</td>
                <td data-label="Собственик" className="px-4 py-3 text-muted">{shop.owner_email ?? '—'}</td>
                <td data-label="План" className="px-4 py-3">
                  {isSuperAdmin && editingId === shop.id ? (
                    <div className="space-y-1.5" style={{ minWidth: 190 }}>
                      <select
                        value={draft.plan_id}
                        onChange={e => setDraft(d => ({ ...d, plan_id: e.target.value }))}
                        className="w-full text-xs px-2 py-1.5 rounded-lg outline-none bg-subtle border border-line text-ink"
                      >
                        {plans.map(p => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                      {draft.plan_id !== 'free' && (
                        <>
                          <label className="flex items-center justify-between gap-2 text-xs text-muted">
                            От
                            <input type="date" value={draft.starts_at}
                              onChange={e => setDraft(d => ({ ...d, starts_at: e.target.value }))}
                              className="text-xs px-2 py-1 rounded-lg outline-none bg-subtle border border-line text-ink" />
                          </label>
                          <label className="flex items-center justify-between gap-2 text-xs text-muted">
                            До
                            <input type="date" value={draft.expires_at}
                              onChange={e => setDraft(d => ({ ...d, expires_at: e.target.value }))}
                              className="text-xs px-2 py-1 rounded-lg outline-none bg-subtle border border-line text-ink" />
                          </label>
                        </>
                      )}
                      {error && <p className="text-xs text-danger">{error}</p>}
                      <div className="flex gap-1.5">
                        <button onClick={() => savePlan(shop.id)} disabled={loadingId === shop.id}
                          className="text-xs font-bold px-3 py-1.5 rounded-lg"
                          style={{ background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', opacity: loadingId === shop.id ? 0.6 : 1 }}>
                          Запази
                        </button>
                        <button onClick={() => setEditingId(null)}
                          className="text-xs px-2.5 py-1.5 rounded-lg border border-line text-muted hover:text-ink">
                          ✕
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold">{plans.find(p => p.id === shop.plan_id)?.name ?? shop.plan_id}</span>
                        {!shop.stripe_subscription_id && shop.plan_id !== 'free' && (
                          <span className="text-xs px-1.5 py-0.5 rounded-full flex-shrink-0 bg-subtle text-muted"
                            title="Планът е зададен ръчно от админ, без Stripe плащане">
                            ръчно
                          </span>
                        )}
                        {isSuperAdmin && (
                          <button onClick={() => startEdit(shop)} className="text-xs font-semibold text-gold hover:underline">
                            Промени
                          </button>
                        )}
                      </div>
                      {shop.plan_id !== 'free' && shop.plan_expires_at && (
                        <p className="text-xs mt-0.5 text-muted">
                          {shop.plan_starts_at ? `${fmt(shop.plan_starts_at)} → ` : 'до '}{fmt(shop.plan_expires_at)}
                        </p>
                      )}
                    </div>
                  )}
                </td>
                <td data-label="Град" className="px-4 py-3 text-muted">{shop.city ?? '—'}</td>
                <td data-label="Статус" className="px-4 py-3">
                  <span className="text-xs px-2 py-1 rounded-full"
                    style={{
                      background: shop.is_active ? 'rgba(34,197,94,0.12)' : 'rgba(239,68,68,0.12)',
                      color: shop.is_active ? 'var(--success)' : 'var(--danger)',
                    }}>
                    {shop.is_active ? 'Активен' : 'Неактивен'}
                  </span>
                </td>
                <td data-label="Подробности" className="px-4 py-3">
                  <Link href={`/stores/${shop.slug}`} target="_blank"
                    className="text-xs font-semibold text-gold">
                    Виж →
                  </Link>
                  <div className="mt-2 space-y-1 text-xs text-muted">
                    <p>{shop.total_sales} продажби · {shop.review_count} отзива · {shop.rating > 0 ? shop.rating.toFixed(1) : '—'}</p>
                    {(['verified', 'top'] as const).map(kind => {
                      const on = kind === 'top' ? !!shop.top_at : !!shop.verified_at
                      return (
                        <label key={kind} className="flex items-center gap-1.5">
                          <input type="checkbox" checked={on} disabled={loadingId === shop.id + kind}
                            onChange={e => setBadge(shop.id, kind, e.target.checked, shop.name)} />
                          {kind === 'top' ? 'Топ производител' : 'Проверен'}
                          {kind === 'verified' && shop.connect_verified && <span title="Активна Stripe Connect сметка. Сама по себе си не дава бадж.">(има Stripe)</span>}
                        </label>
                      )
                    })}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
    </>
  )
}
