'use client'

import { ListingStatus } from '@/components/listings/ListingStatus'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CheckCircle2, Eraser, Flag, Pencil, Trash2, ExternalLink } from 'lucide-react'
import { formatPrice } from '@/lib/utils'
import { LISTING_CONFIRMATION, LISTING_REMOVAL_MESSAGES } from '@/lib/listing-removal'
import type { UserRole } from '@/types'

export interface AdminListingRow {
  id: string
  title: string
  price: number
  currency: string
  is_active: boolean
  archived_at?: string | null
  moderation_status: 'active' | 'flagged'
  moderation_note: string | null
  shop_name: string
  shop_slug: string
  category_name: string | null
  created_at: string
}

type PurgePlan = {
  listing: { id: string; title: string; price: number; currency: string }
  will_delete: { orders: unknown[]; order_items: number; order_status_notifications: number; order_notifications: number; conversations: unknown[]; messages: number; reviews: unknown[]; request_offers: number; favorites: number }
  kept_but_detached: { service_orders: number }
  other_accounts: { id: string; email_masked: string; declared_test: boolean }[]
  confirmation: string
  blockers: string[]
}

export function AdminListingsTable({ listings, viewerRole }: { listings: AdminListingRow[]; viewerRole: UserRole }) {
  const router = useRouter()
  const [flagModalId, setFlagModalId] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [loadingId, setLoadingId] = useState<string | null>(null)
  const canEdit = viewerRole === 'operator' || viewerRole === 'super_admin'

  async function submitFlag() {
    if (!flagModalId || !note.trim()) return
    setLoadingId(flagModalId)
    await fetch(`/api/admin/listings/${flagModalId}/flag`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    })
    setLoadingId(null)
    setFlagModalId(null)
    setNote('')
    router.refresh()
  }

  async function approve(id: string) {
    setLoadingId(id)
    await fetch(`/api/admin/listings/${id}/approve`, { method: 'POST' }).catch(() => null)
    setLoadingId(null)
    router.refresh()
  }

  // Окончателно почистване на потвърдена тестова обява (само super_admin): преглед на всичко засегнато, после изрично потвърждение.
  const [purge, setPurge] = useState<{ id: string; plan: PurgePlan | null; error: string | null; typed: string; busy: boolean; test: string[] } | null>(null)

  async function loadPurge(id: string, test: string[]) {
    setPurge({ id, plan: null, error: null, typed: '', busy: true, test })
    const response = await fetch(`/api/admin/listings/${id}/purge${test.length ? `?test=${test.join(',')}` : ''}`).catch(() => null)
    const body = await response?.json().catch(() => null)
    setPurge({ id, plan: response?.ok ? body : null, error: response?.ok ? null : (body?.error ?? 'Прегледът не се зареди.'), typed: '', busy: false, test })
  }
  const openPurge = (id: string) => loadPurge(id, [])

  async function runPurge() {
    if (!purge?.plan) return
    setPurge({ ...purge, busy: true, error: null })
    const response = await fetch(`/api/admin/listings/${purge.id}/purge`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: purge.typed, testAccounts: purge.test }),
    }).catch(() => null)
    const body = await response?.json().catch(() => null)
    if (response?.ok) { setPurge(null); alert('Обявата и тестовите ѝ зависимости са изтрити окончателно.'); router.refresh(); return }
    setPurge({ ...purge, busy: false, error: body?.error ?? 'Изтриването не беше изпълнено.' })
  }

  async function handleDelete(id: string) {
    if (!confirm(LISTING_CONFIRMATION)) return
    setLoadingId(id)
    const response = await fetch(`/api/admin/listings/${id}/delete`, { method: 'POST' }).catch(() => null)
    const body = await response?.json().catch(() => null)
    setLoadingId(null)
    alert(body?.message ?? body?.error ?? LISTING_REMOVAL_MESSAGES.error)
    router.refresh()
  }

  return (
    <>
      <div className="overflow-hidden rounded-xl border border-line bg-white">
        <div className="overflow-x-auto">
          <table className="responsive-record-table w-full text-sm">
            <thead>
              <tr className="border-b border-line last:border-0">
                {['Обява', 'Магазин', 'Цена', 'Статус', ''].map(h => (
                  <th key={h} className="px-4 py-3 text-left text-xs font-medium tracking-wide text-muted uppercase">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {listings.map(l => (
                <tr key={l.id} className="border-b border-line last:border-0">
                  <td data-label="Обява" className="px-4 py-3">
                    <div className="font-semibold">{l.title}</div>
                    <div className="text-xs text-muted">{l.category_name ?? '—'}</div>
                    {l.moderation_status === 'flagged' && l.moderation_note && (
                      <div className="text-xs mt-1 text-warning">{l.moderation_note}</div>
                    )}
                  </td>
                  <td data-label="Магазин" className="px-4 py-3 text-muted">{l.shop_name}</td>
                  <td data-label="Цена" className="px-4 py-3 font-semibold text-gold">
                    {formatPrice(l.price, l.currency)}
                  </td>
                  <td data-label="Статус" className="px-4 py-3">
                    <ListingStatus listing={l} />
                  </td>
                  <td data-label="Действия" className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Link href={`/listings/${l.id}`} target="_blank" title="Виж"
                        className="p-1.5 rounded-lg bg-subtle text-ink">
                        <ExternalLink size={14} />
                      </Link>
                      {l.moderation_status === 'flagged' && (
                        <button onClick={() => approve(l.id)} title="Одобри и публикувай" aria-label="Одобри и публикувай" disabled={loadingId === l.id}
                          className="rounded-lg bg-success-soft p-1.5 text-success disabled:opacity-50"><CheckCircle2 size={14} /></button>
                      )}
                      <button onClick={() => { setFlagModalId(l.id); setNote('') }} title="Върни за редакция"
                        disabled={loadingId === l.id}
                        className="p-1.5 rounded-lg" style={{ background: 'rgba(234,179,8,0.1)', color: 'var(--warning)', border: 'none', cursor: 'pointer' }}>
                        <Flag size={14} />
                      </button>
                      {canEdit && (
                        <>
                          <Link href={`/admin/listings/${l.id}/edit`} title="Редактирай"
                            className="p-1.5 rounded-lg bg-subtle text-muted">
                            <Pencil size={14} />
                          </Link>
                          <button onClick={() => handleDelete(l.id)} title="Изтрий (при свързани поръчки обявата само се архивира)"
                            disabled={loadingId === l.id}
                            className="p-1.5 rounded-lg bg-danger-soft text-danger">
                            <Trash2 size={14} />
                          </button>
                          {viewerRole === 'super_admin' && (
                            <button onClick={() => openPurge(l.id)} title="Окончателно почистване на тестова обява (само супер админ)"
                              aria-label="Окончателно почистване на тестова обява"
                              className="p-1.5 rounded-lg border border-danger/40 text-danger">
                              <Eraser size={14} />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {purge && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.6)' }}>
          <div role="dialog" aria-modal="true" aria-label="Окончателно почистване" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-white p-6">
            <h3 className="mb-3 flex items-center gap-2 text-lg font-bold text-danger"><Eraser size={18} /> Окончателно почистване</h3>
            {purge.busy && !purge.plan && <p className="text-sm text-muted">Зареждане на засегнатите записи…</p>}
            {purge.error && <p role="alert" className="mb-3 rounded-lg bg-danger-soft p-3 text-sm text-danger">{purge.error}</p>}
            {purge.plan && (
              <>
                <p className="text-sm text-ink"><strong>{purge.plan.listing.title}</strong> · {purge.plan.listing.price} {purge.plan.listing.currency}</p>
                <p className="mt-1 text-xs text-muted">Само за потвърдени тестови обяви. Действието е необратимо (пази се само запис кой и кога го е извършил).</p>
                <h4 className="mt-4 text-sm font-semibold text-ink">Ще бъдат изтрити</h4>
                <ul className="mt-1 list-disc pl-5 text-sm text-ink">
                  <li>обявата (1)</li>
                  <li>поръчки: {purge.plan.will_delete.orders.length} (редове: {purge.plan.will_delete.order_items}, известия: {purge.plan.will_delete.order_status_notifications + purge.plan.will_delete.order_notifications})</li>
                  <li>разговори: {purge.plan.will_delete.conversations.length} (съобщения: {purge.plan.will_delete.messages})</li>
                  <li>ревюта: {purge.plan.will_delete.reviews.length}, оферти: {purge.plan.will_delete.request_offers}, любими: {purge.plan.will_delete.favorites}</li>
                </ul>
                <p className="mt-2 text-xs text-muted">Остават непроменени (само се отделят от обявата): поръчки за услуги — {purge.plan.kept_but_detached.service_orders}.</p>
                {purge.plan.other_accounts.length > 0 && (
                  <fieldset className="mt-4 rounded-lg border border-line p-3 text-sm">
                    <legend className="px-1 text-xs font-semibold text-ink">Други акаунти в тези записи</legend>
                    {purge.plan.other_accounts.map(a => (
                      <label key={a.id} className="flex items-start gap-2 py-1 text-ink">
                        <input type="checkbox" className="mt-1" checked={purge.test.includes(a.id)} disabled={purge.busy}
                          onChange={e => loadPurge(purge.id, e.target.checked ? [...purge.test, a.id] : purge.test.filter(x => x !== a.id))} />
                        <span>{a.email_masked} — потвърждавам, че това е <strong>мой тестов акаунт</strong></span>
                      </label>
                    ))}
                    <p className="mt-1 text-xs text-muted">Без изрична декларация записите на други акаунти блокират изтриването.</p>
                  </fieldset>
                )}
                {purge.plan.blockers.length > 0 ? (
                  <div role="alert" className="mt-4 rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger">
                    <p className="font-semibold">Изтриването е блокирано:</p>
                    <ul className="mt-1 list-disc pl-5">{purge.plan.blockers.map(b => <li key={b}>{b}</li>)}</ul>
                  </div>
                ) : (
                  <label className="mt-4 block text-sm text-ink">
                    За потвърждение въведи <code className="rounded bg-subtle px-1">{purge.plan.confirmation}</code>
                    <input value={purge.typed} onChange={e => setPurge({ ...purge, typed: e.target.value })} autoComplete="off"
                      className="mt-1 w-full rounded-lg border border-line bg-subtle px-3 py-2 text-sm outline-none" />
                  </label>
                )}
              </>
            )}
            <div className="mt-5 flex gap-3">
              <button onClick={() => setPurge(null)} className="flex-1 rounded-xl border border-line py-2.5 text-sm font-semibold text-muted hover:text-ink">Отказ</button>
              {purge.plan && purge.plan.blockers.length === 0 && (
                <button onClick={runPurge} disabled={purge.busy || purge.typed !== purge.plan.confirmation}
                  className="flex-1 rounded-xl bg-danger py-2.5 text-sm font-bold text-white disabled:opacity-40">
                  {purge.busy ? 'Изтриване…' : 'Изтрий окончателно'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {flagModalId && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.6)' }}>
          <div className="w-full max-w-md rounded-2xl border p-6 bg-white border-line">
            <h3 className="font-bold text-lg mb-3 flex items-center gap-2 text-warning">
              <Flag size={18} /> Върни за редакция
            </h3>
            <p className="text-sm mb-3 text-muted">
              Обявата ще бъде скрита от сайта и продавачът ще получи имейл с причината.
            </p>
            <textarea
              value={note}
              onChange={e => setNote(e.target.value)}
              rows={3}
              placeholder="напр. Снимките не отговарят на продукта..."
              className="w-full rounded-lg px-3.5 py-2.5 text-sm outline-none resize-none mb-4 bg-subtle border border-line text-ink"
            />
            <div className="flex gap-3">
              <button onClick={() => setFlagModalId(null)}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold border border-line text-muted hover:text-ink">
                Отказ
              </button>
              <button onClick={submitFlag} disabled={!note.trim() || loadingId === flagModalId}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold"
                style={{ background: 'var(--warning)', color: '#000', border: 'none', cursor: 'pointer', opacity: !note.trim() ? 0.5 : 1 }}>
                {loadingId === flagModalId ? 'Изпращане...' : 'Върни за редакция'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
