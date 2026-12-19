'use client'

import { useMemo, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { ProductImage } from '@/components/listings/ProductImage'
import { getRecentlyViewed, type RecentlyViewedItem } from '@/lib/recently-viewed'
import { BROWSER_PRIVACY_EVENT, browserCookieAllowed, RECENTLY_VIEWED_KEY } from '@/lib/browser-privacy'
import { formatPrice } from '@/lib/utils'
import { CatalogListImpression } from '@/components/analytics/CatalogAnalytics'
import { trackCatalogSelection } from '@/lib/analytics'

function subscribe(onChange: () => void) {
  window.addEventListener('storage', onChange)
  window.addEventListener(BROWSER_PRIVACY_EVENT, onChange)
  return () => { window.removeEventListener('storage', onChange); window.removeEventListener(BROWSER_PRIVACY_EVENT, onChange) }
}

interface Props {
  excludeId?: string
}

export function RecentlyViewedSection({ excludeId }: Props) {
  // The stored JSON string is a stable snapshot; it is empty on the server and during hydration.
  const raw = useSyncExternalStore(subscribe, () => { try { return browserCookieAllowed('functional') ? localStorage.getItem(RECENTLY_VIEWED_KEY) ?? '' : '' } catch { return '' } }, () => '')
  const items = useMemo<RecentlyViewedItem[]>(() => (raw ? getRecentlyViewed() : []).filter(i => i.id !== excludeId), [raw, excludeId])

  if (items.length === 0) return null

  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 pt-2 pb-10 sm:px-6 lg:px-8">
      <CatalogListImpression list="recently_viewed" ids={items.map(item => item.id)} />
      <h2 className="eyebrow mb-4 text-muted!">Наскоро разгледани</h2>
      <div className="flex items-stretch gap-3 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0" style={{ scrollbarWidth: 'thin' }}>
        {items.map((item, index) => (
          <Link
            key={item.id}
            href={`/listings/${item.id}`}
            onNavigate={() => trackCatalogSelection('recently_viewed', item.id, index)}
            className="flex shrink-0 flex-col self-stretch w-32 overflow-hidden rounded-xl border border-line bg-white transition-shadow hover:shadow-raised sm:w-36"
          >
            <div className="relative aspect-square bg-[var(--bg3)] flex items-center justify-center flex-shrink-0">
              {item.image ? (
                <ProductImage src={item.image} alt={item.title} className="object-cover" sizes="144px" thumbnail={144} />
              ) : null}
            </div>
            <div className="p-2 flex flex-col flex-1">
              <p className="text-xs font-semibold leading-snug line-clamp-2 mb-1 min-h-[2rem]" style={{ color: 'var(--text)' }}>
                {item.title}
              </p>
              <p className="mt-auto text-xs font-semibold text-ink">
                {formatPrice(item.price, item.currency)}
              </p>
            </div>
          </Link>
        ))}
      </div>
    </div>
  )
}
