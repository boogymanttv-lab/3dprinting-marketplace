'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { offlineAttempt } from '@/lib/offline-attempt'
import { createClient } from '@/lib/supabase/client'
import { formatPrice } from '@/lib/utils'
import { addToCart } from '@/lib/cart'
import { analyticsMoney, listingAnalyticsItem, trackAnalytics } from '@/lib/analytics'
import { trackStripeCheckout } from '@/lib/analytics-checkout'
import { ShoppingCart } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Choice, DeliveryFields, type Courier, type DeliveryType } from '@/components/checkout/DeliveryFields'
import type { Listing } from '@/types'

interface OrderFormProps {
  listing: Listing
  shopHasInvoice: boolean
  cardEnabled: boolean
  shopName: string
}

type PaymentMethod = 'card' | 'cod' | 'in_person'

// Which payment methods are allowed per delivery type. Card payments
// (via Stripe Connect) only show up if the seller has completed onboarding
// — see `cardEnabled` prop, driven by shops.stripe_connect_charges_enabled.
function allowedPayments(cardEnabled: boolean): Record<DeliveryType, { key: PaymentMethod; label: string }[]> {
  const card = { key: 'card' as const, label: 'С карта' }
  const cod = { key: 'cod' as const, label: 'Наложен платеж' }
  return {
    office:    cardEnabled ? [card, cod] : [cod],
    address:   cardEnabled ? [card, cod] : [cod],
    in_person: [{ key: 'in_person', label: 'Лично' }],
  }
}

export function OrderForm({ listing, shopHasInvoice, cardEnabled, shopName }: OrderFormProps) {
  const ALLOWED_PAYMENTS = allowedPayments(cardEnabled)
  const router = useRouter()
  const [qty, setQty] = useState(1)
  const [addedToCart, setAddedToCart] = useState(false)
  const attempt = useRef<string | null>(null)
  const [deliveryType, setDeliveryType] = useState<DeliveryType>('office')
  const [payment, setPayment] = useState<PaymentMethod>('cod')
  const [courier, setCourier] = useState<Courier>('econt')
  const [address, setAddress] = useState('')
  const [phone, setPhone] = useState('')
  const [needsInvoice, setNeedsInvoice] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // When delivery type changes, auto-select first allowed payment method
  function handleDeliveryChange(type: DeliveryType) {
    setDeliveryType(type)
    setPayment(ALLOWED_PAYMENTS[type][0].key)
    setAddress('')
  }

  const needsCourier = deliveryType === 'office' || deliveryType === 'address'

  const total = listing.price * qty

  async function handleOrder() {
    setLoading(true)
    setError('')

    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
      router.push(`/login?redirectTo=/listings/${listing.id}`)
      return
    }

    if (needsCourier && !address.trim()) {
      setError(deliveryType === 'office' ? 'Моля въведи офис за доставка.' : 'Моля въведи адрес за доставка.')
      setLoading(false)
      return
    }

    if (phone.trim().replace(/[\s()-]/g, '').length < 6) {
      setError('Моля въведи валиден телефон за връзка.')
      setLoading(false)
      return
    }

    if (payment === 'card') {
      try {
        const res = await fetch('/api/stripe/order-checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            attempt: attempt.current ??= crypto.randomUUID(),
            listingId: listing.id,
            quantity: qty,
            deliveryType,
            courier: needsCourier ? courier : undefined,
            address: needsCourier ? address : undefined,
            phone: phone.trim(),
            needsInvoice,
          }),
        })
        const data = await res.json()
        if (res.ok && data.url) {
          trackStripeCheckout(data.sessionId, {
            checkout_type: 'marketplace',
            items: listingAnalyticsItem(listing.id, listing.price, qty),
            ...analyticsMoney(listing.currency, total),
          })
          window.location.assign(data.url)
          return
        }
        setError(data.error || 'Грешка при връзка със Stripe.')
      } catch {
        setError('Грешка при връзка със Stripe.')
      }
      setLoading(false)
      return
    }

    try {
      const order = {
        listing_id: listing.id, shop_id: listing.shop_id, quantity: qty,
        payment_method: payment, buyer_phone: phone.trim(),
        shipping_address: needsCourier
          ? { courier, delivery_type: deliveryType, address }
          : { delivery_type: 'in_person' },
        needs_invoice: needsInvoice,
      }
      const retry = await offlineAttempt(user.id, order)
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...order, attempt: retry.attempt }),
      })
      const data = await res.json()
      if (!res.ok || !data?.order?.id) {
        setError(data?.error || 'Грешка при поръчката. Опитай отново.')
        setLoading(false)
        return
      }
      retry.clear()
    } catch {
      setError('Грешка при поръчката. Опитай отново.')
      setLoading(false)
      return
    }

    trackAnalytics('begin_checkout', {
      checkout_type: 'marketplace',
      items: listingAnalyticsItem(listing.id, listing.price, qty),
      ...analyticsMoney(listing.currency, total),
    })
    router.push('/dashboard/my-orders?success=1')
  }

  function handleAddToCart() {
    const added = addToCart({
      listingId: listing.id,
      title: listing.title,
      price: listing.price,
      currency: listing.currency,
      image: listing.images?.[0] ?? null,
      shopId: listing.shop_id,
      shopName,
      maxQty: listing.quantity,
    }, qty)
    if (added > 0) {
      trackAnalytics('add_to_cart', {
        items: listingAnalyticsItem(listing.id, listing.price, added),
        ...analyticsMoney(listing.currency, listing.price * added),
      })
    }
    setAddedToCart(true)
    setTimeout(() => setAddedToCart(false), 2000)
  }


  if (listing.quantity < 1) {
    return <p role="status" className="rounded-lg bg-subtle px-4 py-3 text-sm text-muted">Няма наличност. Пиши на продавача, за да уточните кога ще е налично.</p>
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="mb-1.5 text-sm font-medium text-ink">Количество</p>
          <div className="inline-flex h-10 items-center overflow-hidden rounded-lg border border-line-strong">
            <button type="button" aria-label="Намали" onClick={() => setQty(q => Math.max(1, q - 1))} className="h-full w-10 text-lg text-ink hover:bg-subtle">−</button>
            <span className="w-10 text-center text-sm font-medium tabular-nums" aria-live="polite">{qty}</span>
            <button type="button" aria-label="Увеличи" onClick={() => setQty(q => Math.min(listing.quantity, q + 1))} className="h-full w-10 text-lg text-ink hover:bg-subtle">+</button>
          </div>
        </div>
        <button type="button" onClick={handleAddToCart} className="mt-6 inline-flex h-10 items-center gap-1.5 rounded-lg border border-line-strong px-3.5 text-sm font-medium text-ink hover:border-ink">
          <ShoppingCart size={15} aria-hidden="true" />
          {addedToCart ? 'Добавено' : 'В количката'}
        </button>
      </div>

      <DeliveryFields
        deliveryType={deliveryType} onDeliveryType={handleDeliveryChange}
        courier={courier} onCourier={setCourier} address={address} onAddress={setAddress} phone={phone} onPhone={setPhone}
        inPersonNote="Ще се договорите с продавача за място и час на предаване чрез съобщения."
      />

      <div>
        <p className="mb-2 text-sm font-medium text-ink">Плащане</p>
        <Choice label="Начин на плащане" value={payment} options={ALLOWED_PAYMENTS[deliveryType]} onChange={setPayment} />
      </div>

      {shopHasInvoice ? (
        <label className="flex cursor-pointer items-center gap-2.5 text-sm text-ink">
          <input type="checkbox" checked={needsInvoice} onChange={e => setNeedsInvoice(e.target.checked)} className="size-4 accent-[#0A0A0A]" />
          Искам фактура
        </label>
      ) : (
        <p className="text-[13px] text-muted">Магазинът не издава фактури.</p>
      )}

      {error && <p role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p>}

      <Button type="button" variant="primary" size="lg" className="w-full" onClick={handleOrder} loading={loading}>
        {loading ? 'Обработка…' : `Поръчай · ${formatPrice(total, listing.currency)}`}
      </Button>
    </div>
  )
}
