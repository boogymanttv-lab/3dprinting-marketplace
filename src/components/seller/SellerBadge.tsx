import { cn } from '@/lib/utils'
import { sellerTypeLabels, type SellerTypeState } from '@/lib/foundation/seller'

/** Seller type badge (same visual language as the shop badges). Renders nothing for unset/unknown types, so it is invisible while the rule is off. */
export function SellerBadge({ type, className }: { type: SellerTypeState | null | undefined; className?: string }) {
  if (!type || type === 'unset') return null
  return (
    <span className={cn('inline-flex items-center rounded-md border border-line bg-white px-1.5 py-0.5 text-[11px] leading-4 font-medium whitespace-nowrap text-muted', className)}>
      {sellerTypeLabels[type]}
    </span>
  )
}
