'use client'

import { ListingStatus } from '@/components/listings/ListingStatus'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CheckCircle2, Flag, Pencil, Trash2, ExternalLink } from 'lucide-react'
import { formatPrice } from '@/lib/utils'
import { LISTING_CONFIRMATION, LISTING_REMOVAL_MESSAGES } from '@/lib/listing-removal'
import type { UserRole } from '@/types'

export interface AdminListingRow {
  id: string
  title: string
  price: number
  currency: string
  is_active: boolean
  moderation_status: 'active' | 'flagged'
  moderation_note: string | null
  shop_name: string
  shop_slug: string
  category_name: string | null
  created_at: string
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
          <table className="w-full text-sm">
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
                  <td className="px-4 py-3">
                    <div className="font-semibold">{l.title}</div>
                    <div className="text-xs" style={{ color: 'var(--muted)' }}>{l.category_name ?? '—'}</div>
                    {l.moderation_status === 'flagged' && l.moderation_note && (
                      <div className="text-xs mt-1" style={{ color: 'var(--warning)' }}>{l.moderation_note}</div>
                    )}
                  </td>
                  <td className="px-4 py-3" style={{ color: 'var(--muted)' }}>{l.shop_name}</td>
                  <td className="px-4 py-3 font-semibold" style={{ color: 'var(--accent)' }}>
                    {formatPrice(l.price, l.currency)}
                  </td>
                  <td className="px-4 py-3">
                    <ListingStatus listing={l} />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Link href={`/listings/${l.id}`} target="_blank" title="Виж"
                        className="p-1.5 rounded-lg" style={{ background: 'var(--bg3)', color: 'var(--text)' }}>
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
                            className="p-1.5 rounded-lg" style={{ background: 'rgba(10,10,10,0.05)', color: 'var(--muted)' }}>
                            <Pencil size={14} />
                          </Link>
                          <button onClick={() => handleDelete(l.id)} title="Изтрий"
                            disabled={loadingId === l.id}
                            className="p-1.5 rounded-lg" style={{ background: 'rgba(239,68,68,0.1)', color: 'var(--danger)', border: 'none', cursor: 'pointer' }}>
                            <Trash2 size={14} />
                          </button>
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

      {flagModalId && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.6)' }}>
          <div className="w-full max-w-md rounded-2xl border p-6" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
            <h3 className="font-bold text-lg mb-3 flex items-center gap-2" style={{ color: 'var(--warning)' }}>
              <Flag size={18} /> Върни за редакция
            </h3>
            <p className="text-sm mb-3" style={{ color: 'var(--muted)' }}>
              Обявата ще бъде скрита от сайта и продавачът ще получи имейл с причината.
            </p>
            <textarea
              value={note}
              onChange={e => setNote(e.target.value)}
              rows={3}
              placeholder="напр. Снимките не отговарят на продукта..."
              className="w-full rounded-lg px-3.5 py-2.5 text-sm outline-none resize-none mb-4"
              style={{ background: 'var(--bg2)', border: '1px solid var(--border)', color: 'var(--text)' }}
            />
            <div className="flex gap-3">
              <button onClick={() => setFlagModalId(null)}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold"
                style={{ border: '1px solid var(--border)', color: 'var(--muted)', background: 'transparent', cursor: 'pointer' }}>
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
