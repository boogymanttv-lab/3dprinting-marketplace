import { Check } from 'lucide-react'
import { ORDER_STATUS_LABELS, type OrderStatus } from '@/types'
import { paymentLabel } from '@/lib/order-display'
import { Badge, type BadgeVariant } from '@/components/ui/Badge'
import { cn } from '@/lib/utils'

const STATUS_VARIANT: Record<OrderStatus, BadgeVariant> = {
  new: 'gold',
  accepted: 'info',
  processing: 'info',
  shipped: 'neutral',
  completed: 'success',
  cancelled: 'danger',
}

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <Badge variant={STATUS_VARIANT[status] ?? 'muted'}>{ORDER_STATUS_LABELS[status] ?? 'Статус за проверка'}</Badge>
}

export function OrderState({ status, method, intent }: { status: OrderStatus; method: string; intent?: string | null }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <OrderStatusBadge status={status} />
      <span className="text-xs text-muted">{paymentLabel(method, intent)}</span>
    </div>
  )
}

export const ORDER_FLOW: OrderStatus[] = ['new', 'accepted', 'processing', 'shipped', 'completed']

/** The order's progress through the real status flow; a cancelled order shows where it stopped. */
export function OrderTimeline({ status, orientation = 'horizontal' }: { status: OrderStatus; orientation?: 'horizontal' | 'vertical' }) {
  const current = ORDER_FLOW.indexOf(status)
  const cancelled = status === 'cancelled'
  if (cancelled) {
    return <p className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-sm text-danger">Поръчката е отменена.</p>
  }
  return (
    <div>
    <ol className={cn(orientation === 'vertical' ? 'space-y-0' : 'flex items-start')} aria-label="Етап на поръчката">
      {ORDER_FLOW.map((step, index) => {
        const done = index < current
        const active = index === current
        return (
          <li key={step} aria-current={active ? 'step' : undefined}
            className={cn('relative', orientation === 'vertical' ? 'flex gap-3 pb-5 last:pb-0' : 'flex flex-1 flex-col items-center text-center')}>
            {orientation === 'horizontal' && index > 0 && (
              <span aria-hidden="true" className={cn('absolute top-3 right-1/2 h-px w-full', index <= current ? 'bg-ink' : 'bg-line')} />
            )}
            {orientation === 'vertical' && index < ORDER_FLOW.length - 1 && (
              <span aria-hidden="true" className={cn('absolute top-6 left-3 h-full w-px -translate-x-1/2', done ? 'bg-ink' : 'bg-line')} />
            )}
            <span className={cn('relative z-10 inline-flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold',
              done ? 'border-ink bg-ink text-white' : active ? 'border-gold bg-gold text-white' : 'border-line-strong bg-white text-muted')}>
              {done ? <Check size={12} strokeWidth={3} aria-hidden="true" /> : index + 1}
            </span>
            <span className={cn('text-xs', orientation === 'vertical' ? 'pt-1' : 'mt-1.5 hidden sm:block', active ? 'font-medium text-ink' : 'text-muted')}>
              {ORDER_STATUS_LABELS[step]}
              {done && <span className="sr-only"> (завършен етап)</span>}
            </span>
          </li>
        )
      })}
    </ol>
    {orientation === 'horizontal' && (
      <p className="mt-2 text-center text-xs font-medium text-ink sm:hidden">
        Етап {Math.max(current, 0) + 1} от {ORDER_FLOW.length}: {ORDER_STATUS_LABELS[status]}
      </p>
    )}
    </div>
  )
}
