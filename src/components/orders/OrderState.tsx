import { ORDER_STATUS_COLORS, ORDER_STATUS_LABELS, type OrderStatus } from '@/types'
import { paymentLabel } from '@/lib/order-display'

export function OrderState({ status, method, intent }: { status: OrderStatus; method: string; intent?: string | null }) {
  const colors = ORDER_STATUS_COLORS[status]
  return <div className="flex flex-col items-start gap-1">
    <span className="text-xs px-2.5 py-1 rounded-full font-bold"
      style={colors ? { background:colors.bg, color:colors.text } : undefined}>
      {ORDER_STATUS_LABELS[status] ?? 'Статус за проверка'}
    </span>
    <span className="text-xs" style={{ color:'var(--muted)' }}>{paymentLabel(method,intent)}</span>
  </div>
}
