'use client'

import { analyticsMoney, listingAnalyticsItem, trackAnalytics } from '@/lib/analytics'

import { useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ProductImage } from '@/components/listings/ProductImage'
import { ArrowLeft, Minus, Plus, Trash2, ShoppingCart } from 'lucide-react'
import { offlineAttempt } from '@/lib/offline-attempt'
import { createClient } from '@/lib/supabase/client'
import { formatPrice } from '@/lib/utils'
import { Button, ButtonLink } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/States'
import { DeliveryFields, type Courier, type DeliveryType } from '@/components/checkout/DeliveryFields'
import { cartStorageSnapshot, subscribeToCart, parseCart, updateCartQty, removeFromCart, type CartItem } from '@/lib/cart'

export default function CartPage() {
  const router = useRouter()
  const snapshot = useSyncExternalStore(subscribeToCart, cartStorageSnapshot, () => null)
  const items = parseCart(snapshot)
  const loaded = snapshot !== null
  const [deliveryType, setDeliveryType] = useState<DeliveryType>('office')
  const [courier, setCourier] = useState<Courier>('econt')
  const [address, setAddress] = useState('')
  const [phone, setPhone] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  function changeQty(listingId: string, qty: number) {
    updateCartQty(listingId, qty)
  }

  function remove(listingId: string) {
    removeFromCart(listingId)
  }

  const grandTotal = items.reduce((sum, i) => sum + i.price * i.qty, 0)
  const shopGroups = items.reduce<Record<string, { shopName: string; items: CartItem[] }>>((acc, item) => {
    if (!acc[item.shopId]) acc[item.shopId] = { shopName: item.shopName, items: [] }
    acc[item.shopId].items.push(item)
    return acc
  }, {})

  const needsCourier = deliveryType === 'office' || deliveryType === 'address'

  async function handleCheckout() {
    setError('')

    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      router.push('/login?redirectTo=/cart')
      return
    }

    if (needsCourier && !address.trim()) {
      setError(deliveryType === 'office' ? 'Моля въведи офис за доставка.' : 'Моля въведи адрес за доставка.')
      return
    }
    if (phone.trim().replace(/[\s()-]/g, '').length < 6) {
      setError('Моля въведи валиден телефон за връзка.')
      return
    }
    if (items.length === 0) return

    setLoading(true)

    const shipping_address = needsCourier
      ? { courier, delivery_type: deliveryType, address }
      : { delivery_type: 'in_person' }
    const payment_method = deliveryType === 'in_person' ? 'in_person' : 'cod'

    // Групираме по магазин — 1 поръчка с няколко артикула на магазин,
    // вместо по 1 поръчка на артикул.
    const groups = items.reduce<Record<string, CartItem[]>>((acc, item) => {
      (acc[item.shopId] ??= []).push(item)
      return acc
    }, {})

    const failures: string[] = []
    let checkoutRecorded = false
    for (const [shopId, groupItems] of Object.entries(groups)) {
      const order = {
        shop_id: shopId,
        items: groupItems.map(i => ({ listing_id: i.listingId, quantity: i.qty })),
        payment_method, buyer_phone: phone.trim(), shipping_address, needs_invoice: false,
      }
      const shopName = groupItems[0].shopName
      try {
        const retry = await offlineAttempt(user.id, order)
        const res = await fetch('/api/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...order, attempt: retry.attempt }),
        })
        const result = await res.json().catch(() => null)
        if (!res.ok || !result?.order?.id) {
          failures.push(`${shopName}: ${result?.error || 'Поръчката още не е потвърдена.'}`)
          continue
        }
        for (const item of groupItems) removeFromCart(item.listingId)
        if (!checkoutRecorded) {
          const currency = items[0].currency
          const sameCurrency = items.every(item => item.currency === currency)
          trackAnalytics('begin_checkout', {
            checkout_type: 'marketplace',
            items: items.flatMap(item => listingAnalyticsItem(item.listingId, sameCurrency ? item.price : undefined, item.qty)),
            ...(sameCurrency ? analyticsMoney(currency, items.reduce((sum, item) => sum + item.price * item.qty, 0)) : {}),
          })
          checkoutRecorded = true
        }
        retry.clear()
      } catch {
        failures.push(`${shopName}: Не получихме потвърждение. Опитай отново със същите артикули.`)
      }
    }

    setLoading(false)

    if (!failures.length) router.push('/dashboard/my-orders?success=1')
    else setError(failures.join(' '))

  }

  if (!loaded) return null
  const count = items.reduce((n, i) => n + i.qty, 0)
  const shopCount = Object.keys(shopGroups).length

  return (
    <div className="checkout-page mx-auto max-w-6xl px-4 py-6 sm:px-6 md:py-9">
      <div className="checkout-heading mb-6">
        <Link href="/listings" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-ink">
          <ArrowLeft size={14} aria-hidden="true" /> Продължи пазаруването
        </Link>
        <h1 className="mt-3 text-[32px] font-bold tracking-[-0.02em] text-ink">Количка</h1>
        {items.length > 0 && <p className="mt-1 text-sm text-muted">{count} {count === 1 ? 'артикул' : 'артикула'} от {shopCount} {shopCount === 1 ? 'магазин' : 'магазина'}</p>}
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={<ShoppingCart size={22} aria-hidden="true" />}
          title="Количката е празна"
          description="Добави изделия от каталога. Поръчките се обработват отделно за всеки магазин."
          action={<ButtonLink href="/listings">Разгледай каталога</ButtonLink>}
        />
      ) : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="space-y-8">
            <section aria-labelledby="cart-items" className="space-y-4">
              <h2 id="cart-items" className="text-lg font-semibold text-ink">1. Артикули</h2>
              {Object.entries(shopGroups).map(([shopId, group]) => (
                <div key={shopId} className="overflow-hidden rounded-xl border border-line bg-white">
                  <p className="border-b border-line bg-subtle px-4 py-2.5 text-[13px] font-medium text-ink">{group.shopName}</p>
                  <ul className="divide-y divide-line">
                    {group.items.map(item => (
                      <li key={item.listingId} className="flex items-center gap-3 p-4">
                        <span className="relative size-16 shrink-0 overflow-hidden rounded-lg bg-subtle">
                          {item.image && <ProductImage src={item.image} alt={item.title} sizes="64px" thumbnail={64} className="object-cover" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <Link href={`/listings/${item.listingId}`} className="block line-clamp-2 text-sm font-medium text-ink hover:underline">{item.title}</Link>
                          <p className="mt-0.5 text-[13px] text-muted tabular-nums">{formatPrice(item.price, item.currency)} / бр.</p>
                          <div className="mt-2 inline-flex h-11 items-center overflow-hidden rounded-md border border-line-strong">
                            <button type="button" aria-label="Намали количеството" onClick={() => changeQty(item.listingId, item.qty - 1)} className="flex h-full w-11 items-center justify-center text-ink hover:bg-subtle"><Minus size={13} aria-hidden="true" /></button>
                            <span className="w-8 text-center text-sm tabular-nums" aria-live="polite">{item.qty}</span>
                            <button type="button" aria-label="Увеличи количеството" disabled={item.qty >= item.maxQty} onClick={() => changeQty(item.listingId, Math.min(item.maxQty, item.qty + 1))} className="flex h-full w-11 items-center justify-center text-ink hover:bg-subtle disabled:text-muted/50"><Plus size={13} aria-hidden="true" /></button>
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-2">
                          <p className="text-sm font-semibold text-ink tabular-nums">{formatPrice(item.price * item.qty, item.currency)}</p>
                          <button type="button" onClick={() => remove(item.listingId)} aria-label={`Премахни ${item.title}`} className="inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-danger-soft hover:text-danger"><Trash2 size={15} aria-hidden="true" /></button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>

            <section aria-labelledby="cart-delivery" className="space-y-4">
              <h2 id="cart-delivery" className="text-lg font-semibold text-ink">2. Доставка и контакт</h2>
              <div className="rounded-xl border border-line bg-white p-5">
                <DeliveryFields
                  deliveryType={deliveryType} onDeliveryType={t => { setDeliveryType(t); setAddress('') }}
                  courier={courier} onCourier={setCourier} address={address} onAddress={setAddress} phone={phone} onPhone={setPhone}
                  inPersonNote="Ще се договорите с всеки продавач поотделно за място и час на предаване чрез съобщения."
                />
              </div>
            </section>
          </div>

          <aside className="lg:sticky lg:top-24 lg:self-start">
            <div className="checkout-summary rounded-lg border border-line bg-white p-5 sm:p-6">
              <h2 className="text-lg font-semibold text-ink">3. Обобщение</h2>
              <dl className="mt-4 space-y-2 text-sm">
                {Object.values(shopGroups).map(g => (
                  <div key={g.shopName} className="flex justify-between gap-3">
                    <dt className="truncate text-muted">{g.shopName}</dt>
                    <dd className="tabular-nums text-ink">{formatPrice(g.items.reduce((sum, i) => sum + i.price * i.qty, 0), g.items[0].currency)}</dd>
                  </div>
                ))}
                <div className="flex justify-between border-t border-line pt-3 text-base font-semibold text-ink">
                  <dt>Общо</dt><dd className="tabular-nums">{formatPrice(grandTotal)}</dd>
                </div>
              </dl>
              <p className="mt-4 rounded-lg bg-subtle px-3.5 py-3 text-[13px] leading-relaxed text-muted">
                Плащане с наложен платеж{deliveryType === 'in_person' ? ' или лично' : ''}. Всеки продавач обработва своята част от поръчката отделно.
              </p>
              {error && <p role="alert" className="mt-4 rounded-lg border border-danger/20 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p>}
              <Button type="button" variant="primary" size="lg" className="mt-5 w-full" onClick={handleCheckout} loading={loading}>
                {loading ? 'Обработка…' : `Поръчай · ${formatPrice(grandTotal)}`}
              </Button>
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}
