'use client'

import { useEffect } from 'react'
import { useSearchParams } from 'next/navigation'
import { analyticsMoney, listingAnalyticsItem, subscribeToAnalyticsConsent, trackAnalytics, type CatalogList } from '@/lib/analytics'

export function CatalogListImpression({ list, ids }: { list: CatalogList; ids: string[] }) {
  useEffect(() => {
    const items = ids.slice(0, 200).flatMap((id, index) => listingAnalyticsItem(id, undefined, undefined, index))
    if (items.length === 0) return

    function report() {
      trackAnalytics('view_item_list', { item_list_id: list, items }, `list:${list}`)
    }
    report()
    return subscribeToAnalyticsConsent(report)
  }, [list, ids])
  return null
}

export function CatalogItemImpression({ id, price, currency }: { id: string; price: number; currency: string }) {
  useEffect(() => {
    function report() {
      const items = listingAnalyticsItem(id, price)
      if (items.length) trackAnalytics('view_item', { items, ...analyticsMoney(currency, price) }, `item:${id}`)
    }
    report()
    return subscribeToAnalyticsConsent(report)
  }, [id, price, currency])
  return null
}

export function SearchImpression({ area, count }: { area: 'listings' | 'stores'; count: number }) {
  const search = useSearchParams()
  useEffect(() => {
    // Search terms are free text. Report only that results were served, including zero matches.
    trackAnalytics('search', { search_term: '[redacted]', search_area: area, results_count: count }, `search:${area}`)
  }, [area, count, search])
  return null
}
