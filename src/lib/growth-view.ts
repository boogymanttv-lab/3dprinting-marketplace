import { hasAnalyticsConsent, subscribeToAnalyticsConsent } from '@/lib/analytics'

// The browser sends an aggregate view only after analytics consent. Session keys prevent
// duplicate effect runs and repeat views of the same target within this tab.
export function observeGrowthView(kind: 'shop' | 'listing', id: string) {
  function record() {
    if (!hasAnalyticsConsent()) return
    const key = `growth-view:${kind}:${id}`
    try {
      if (sessionStorage.getItem(key)) return
      sessionStorage.setItem(key, '1')
    } catch { return }
    const path = kind === 'shop' ? `/api/growth/shop-view/${id}` : `/api/listings/${id}/view`
    void fetch(path, { method: 'POST', keepalive: true, headers: { 'X-PrintingBG-Analytics-Consent': 'granted' } })
      .then(r => { if (!r.ok) try { sessionStorage.removeItem(key) } catch { /* unavailable */ } })
      .catch(() => { try { sessionStorage.removeItem(key) } catch { /* unavailable */ } })
  }
  record()
  return subscribeToAnalyticsConsent(record)
}

export function acceptsGrowthView(request: Request) {
  if (request.headers.get('x-printingbg-analytics-consent') !== 'granted') return false
  const origin = request.headers.get('origin')
  if (!origin) return false
  try { return new URL(origin).host === new URL(request.url).host } catch { return false }
}
