import { BadgeCheck, Sparkles, Trophy, Megaphone } from 'lucide-react'
import { cn } from '@/lib/utils'
import { BADGE_INFO, shopBadges, type BadgeSource, type ShopBadgeKey } from '@/lib/shop-badges'

const STYLE: Record<ShopBadgeKey | 'sponsored', { className: string; Icon: typeof BadgeCheck }> = {
  top: { className: 'bg-ink text-white', Icon: Trophy },
  verified: { className: 'bg-success-soft text-success', Icon: BadgeCheck },
  new: { className: 'bg-sand text-ink', Icon: Sparkles },
  sponsored: { className: 'bg-white text-muted border border-line', Icon: Megaphone },
}

export function ShopBadge({ kind, className, compact = false }: { kind: ShopBadgeKey | 'sponsored'; className?: string; compact?: boolean }) {
  const { className: tone, Icon } = STYLE[kind]
  const info = BADGE_INFO[kind]
  return (
    <span title={info.description}
      className={cn('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] leading-4 font-medium whitespace-nowrap', tone, className)}>
      <Icon size={11} aria-hidden="true" />
      {compact ? info.label.replace(' производител', '') : info.label}
      <span className="sr-only">. {info.description}</span>
    </span>
  )
}

/** Inline row for shop profiles and the listing page. */
export function ShopBadges({ shop, className }: { shop: BadgeSource; className?: string }) {
  const keys = shopBadges(shop)
  if (keys.length === 0) return null
  return <span className={cn('inline-flex flex-wrap items-center gap-1.5', className)}>{keys.map(k => <ShopBadge key={k} kind={k} />)}</span>
}

/** One small badge pinned to the top-right corner of a card (the strongest one). */
export function CornerShopBadge({ shop, className }: { shop: BadgeSource | null | undefined; className?: string }) {
  if (!shop) return null
  const key = shopBadges(shop)[0]
  if (!key) return null
  return <ShopBadge kind={key} compact className={cn('absolute z-10 shadow-sm', className ?? 'top-2.5 right-2.5')} />
}
