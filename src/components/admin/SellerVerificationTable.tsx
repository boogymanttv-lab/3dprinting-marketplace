'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { sellerTypeLabels, verificationLabels, VERIFICATION_STATUSES, type SellerTypeState, type VerificationStatus } from '@/lib/foundation/seller'

export interface SellerRow { stripe_state?: string | null; stripe_type_review?: boolean; shop_id: string; name: string; slug: string; seller_type: SellerTypeState; verification_status: VerificationStatus; declared_trader: boolean | null; declared_at: string | null }

export function SellerVerificationTable({ rows }: { rows: SellerRow[] }) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  async function setStatus(id: string, status: VerificationStatus) {
    setBusy(id); setMessage(null)
    const res = await fetch(`/api/admin/sellers/${id}/verification`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) })
    setBusy(null)
    if (res.ok) router.refresh(); else setMessage('Статусът не беше записан.')
  }

  return (
    <div>
      {message && <p role="status" className="mb-3 text-sm text-danger">{message}</p>}
      <div className="overflow-x-auto rounded-xl border border-line bg-white">
        <table className="responsive-record-table w-full text-sm">
          <thead className="text-left text-xs text-muted">
            <tr><th className="p-3 font-medium">Магазин</th><th className="p-3 font-medium">Тип</th><th className="p-3 font-medium">Декларация</th><th className="p-3 font-medium">Статус</th><th className="p-3 font-medium">Stripe</th></tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.shop_id} className="border-t border-line">
                <td data-label="Магазин" className="p-3 font-medium text-ink">{r.name}</td>
                <td data-label="Тип" className="p-3">{sellerTypeLabels[r.seller_type]}</td>
                <td data-label="Декларация" className="p-3 text-muted">{r.declared_at ? `${r.declared_trader ? 'Търговец' : 'Нетърговец'} · ${new Date(r.declared_at).toLocaleDateString('bg-BG')}` : '—'}</td>
                <td data-label="Статус" className="p-3">
                  {r.verification_status === 'confirmed' && (!r.declared_at || r.seller_type === 'unset') && <p className="mb-1 text-xs text-danger">Несъответствие — нужен е преглед</p>}
                  {!r.declared_at && <p className="mb-1 text-xs text-muted">Липсва декларация</p>}
                  {r.declared_at && r.seller_type !== 'unset' && r.stripe_state === 'enabled' && !r.stripe_type_review &&
                    r.verification_status !== 'confirmed' && <p className="mb-1 text-xs text-muted">Комплектно за административен преглед</p>}
                  <label className="sr-only" htmlFor={`st-${r.shop_id}`}>Статус на {r.name}</label>
                  <select id={`st-${r.shop_id}`} value={r.verification_status} disabled={busy === r.shop_id}
                    onChange={e => setStatus(r.shop_id, e.target.value as VerificationStatus)}
                    className="rounded-lg border border-line bg-white px-2 py-1 text-sm">
                    {VERIFICATION_STATUSES.map(s => <option key={s} value={s} disabled={s === 'confirmed' && !r.declared_at && r.verification_status !== 'confirmed'}>{verificationLabels[s]}</option>)}
                  </select>
                </td>
                <td data-label="Stripe" className="p-3 text-muted">{r.stripe_state ?? '—'}{r.stripe_type_review ? <span className="block text-danger">Типът в Stripe се различава от декларирания — за преглед</span> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
