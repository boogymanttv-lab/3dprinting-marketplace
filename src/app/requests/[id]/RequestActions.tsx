'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { formatPrice, formatRelativeTime } from '@/lib/utils'
import { trackAnalytics } from '@/lib/analytics'
import Link from 'next/link'
import { Field, Input, Textarea } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'

// ── Seller: submit an offer ──────────────────────────
interface OfferFormProps {
  requestId: string
  shopId: string
  currency: string
}

export function OfferForm({ requestId, shopId, currency }: OfferFormProps) {
  const router = useRouter()
  const [price, setPrice] = useState('')
  const [etaDays, setEtaDays] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!price || parseFloat(price) <= 0) { setError('Въведи валидна цена.'); return }

    setLoading(true)
    const supabase = createClient()
    const { error: insertError } = await supabase.from('request_offers').insert({
      request_id: requestId,
      shop_id: shopId,
      price: parseFloat(price),
      currency,
      eta_days: etaDays ? parseInt(etaDays) : null,
      message: message.trim() || null,
    })

    if (insertError) {
      setError(insertError.message?.includes('лимит') ? insertError.message : 'Грешка при изпращане на офертата. Опитай отново.')
      setLoading(false)
      return
    }

    trackAnalytics('quote_submitted', undefined)
    router.refresh()
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-line bg-white p-5">
      <div>
        <h2 className="text-base font-semibold text-ink">Предложи оферта</h2>
        <p className="mt-1 text-[13px] text-muted">Купувачът вижда цената, срока и съобщението ти.</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Цена (€)" required>{f => <Input {...f} type="number" min="0.01" step="0.01" value={price} onChange={e => setPrice(e.target.value)} placeholder="25.00" />}</Field>
        <Field label="Срок (дни)">{f => <Input {...f} type="number" min="1" value={etaDays} onChange={e => setEtaDays(e.target.value)} placeholder="3" />}</Field>
      </div>
      <Field label="Съобщение">{f => <Textarea {...f} rows={3} value={message} onChange={e => setMessage(e.target.value)} placeholder="Напр. мога да го направя от PETG за по-голяма здравина." />}</Field>
      {error && <p role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p>}
      <Button type="submit" variant="primary" size="lg" className="w-full" loading={loading}>{loading ? 'Изпращане…' : 'Изпрати оферта'}</Button>
    </form>
  )
}

// ── Buyer: view + accept offers ──────────────────────
interface Offer {
  id: string
  price: number
  currency: string
  eta_days: number | null
  message: string | null
  status: string
  created_at: string
  shop: { id: string; name: string; slug: string; rating: number; review_count: number; logo_url: string | null } | null
}

interface OffersListProps {
  offers: Offer[]
  requestOpen: boolean
}

export function OffersList({ offers, requestOpen }: OffersListProps) {
  const router = useRouter()
  const [loadingId, setLoadingId] = useState<string | null>(null)
  const [error, setError] = useState('')

  async function handleAccept(offerId: string) {
    setError('')
    setLoadingId(offerId)
    const supabase = createClient()
    const { data: listingId, error: rpcError } = await supabase.rpc('accept_request_offer', { p_offer_id: offerId })

    if (rpcError || !listingId) {
      setError(rpcError?.message ?? 'Грешка при приемане на офертата.')
      setLoadingId(null)
      return
    }

    trackAnalytics('quote_accepted', undefined)
    router.push(`/listings/${listingId}?fromRequest=1`)
  }

  if (offers.length === 0) {
    return <p className="rounded-xl border border-dashed border-line-strong bg-subtle p-6 text-center text-sm text-muted">Още няма оферти. Производителите виждат заявката и ще предложат цена и срок.</p>
  }

  const cheapest = Math.min(...offers.map(o => o.price))
  return (
    <div className="space-y-3">
      {error && <p role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p>}
      <ul className="space-y-3">
        {offers.map(offer => (
          <li key={offer.id} className="rounded-xl border border-line bg-white p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-medium text-ink">
                  {offer.shop ? <Link href={`/stores/${offer.shop.slug}`} className="hover:underline">{offer.shop.name}</Link> : 'Магазин'}
                </p>
                {(offer.shop?.review_count ?? 0) > 0 && <p className="text-[13px] text-muted">{offer.shop?.rating.toFixed(1)} · {offer.shop?.review_count} отзива</p>}
              </div>
              <div className="text-right">
                <p className="text-xl font-semibold text-ink tabular-nums">{formatPrice(offer.price, offer.currency)}</p>
                {offers.length > 1 && offer.price === cheapest && <Badge variant="success">Най-ниска цена</Badge>}
              </div>
            </div>
            {offer.eta_days && <p className="mt-2 text-[13px] text-muted">Срок: ~{offer.eta_days} {offer.eta_days === 1 ? 'ден' : 'дни'}</p>}
            {offer.message && <p className="mt-3 rounded-lg bg-subtle p-3 text-sm text-ink">{offer.message}</p>}
            <div className="mt-4 flex items-center justify-between gap-3">
              <time className="text-xs text-muted">{formatRelativeTime(offer.created_at)}</time>
              {offer.status === 'accepted' ? <Badge variant="success">Приета</Badge>
                : offer.status === 'declined' ? <Badge variant="muted">Отхвърлена</Badge>
                : requestOpen ? <Button type="button" size="sm" onClick={() => handleAccept(offer.id)} loading={loadingId === offer.id}>{loadingId === offer.id ? 'Приемане…' : 'Приеми офертата'}</Button> : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
