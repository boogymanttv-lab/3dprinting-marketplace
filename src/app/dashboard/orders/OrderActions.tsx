'use client'

import { useState } from 'react'
import { Check, Truck, X } from 'lucide-react'
import type { OrderStatus } from '@/types'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'

const NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  new: 'accepted',
  accepted: 'processing',
  processing: 'shipped',
  shipped: 'completed',
}

const NEXT_LABEL: Partial<Record<OrderStatus, string>> = {
  new: 'Приеми',
  accepted: 'Започни изработка',
  processing: 'Маркирай като изпратена',
  shipped: 'Маркирай като завършена',
}

interface Props {
  orderId: string
  status: OrderStatus
  layout?: 'row' | 'stack'
}

/** Moves an order to its next real status through the existing /api/orders/[id]/status route. */
export function OrderActions({ orderId, status, layout = 'stack' }: Props) {
  const [showTracking, setShowTracking] = useState(false)
  const [trackingNumber, setTrackingNumber] = useState('')

  const next = NEXT_STATUS[status]
  const nextLabel = NEXT_LABEL[status]
  const isShipping = next === 'shipped'
  const canCancel = status === 'new' || status === 'accepted' || status === 'processing'

  if (!next) return null

  return (
    <div className={cn('flex gap-2', layout === 'stack' ? 'flex-col' : 'flex-wrap items-center')}>
      {isShipping && showTracking ? (
        <form action={`/api/orders/${orderId}/status`} method="POST" className="flex w-full flex-col gap-2 sm:min-w-64">
          <input type="hidden" name="status" value="shipped" />
          <label htmlFor={`tracking-${orderId}`} className="text-xs font-medium text-ink">Номер на товарителница</label>
          <input
            id={`tracking-${orderId}`}
            name="tracking_number"
            value={trackingNumber}
            onChange={e => setTrackingNumber(e.target.value)}
            placeholder="напр. 1234567890"
            autoFocus
            className="h-10 w-full rounded-lg border border-line-strong bg-white px-3 text-sm text-ink focus:border-ink focus:ring-4 focus:ring-gold/15 focus:outline-none"
          />
          <div className="flex gap-2">
            <Button type="submit" variant="primary" size="sm" className="flex-1" leading={<Truck size={14} aria-hidden="true" />}>Потвърди изпращане</Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setShowTracking(false)} aria-label="Откажи въвеждането"><X size={14} aria-hidden="true" /></Button>
          </div>
        </form>
      ) : isShipping ? (
        <Button type="button" variant="primary" size="sm" onClick={() => setShowTracking(true)} leading={<Truck size={14} aria-hidden="true" />}>{nextLabel}</Button>
      ) : (
        <form action={`/api/orders/${orderId}/status`} method="POST">
          <input type="hidden" name="status" value={next} />
          <Button type="submit" variant="primary" size="sm" className="w-full" leading={<Check size={14} aria-hidden="true" />}>{nextLabel}</Button>
        </form>
      )}

      {canCancel && !(isShipping && showTracking) && (
        <form action={`/api/orders/${orderId}/status`} method="POST"
          onSubmit={event => { if (!confirm('Да откажа ли поръчката? Купувачът ще види, че е отменена.')) event.preventDefault() }}>
          <input type="hidden" name="status" value="cancelled" />
          <Button type="submit" variant="ghost" size="sm" className="w-full text-danger hover:bg-danger-soft">Откажи поръчката</Button>
        </form>
      )}
    </div>
  )
}
