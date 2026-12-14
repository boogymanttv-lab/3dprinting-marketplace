'use client'

import { useEffect } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { subscribeToAnalyticsConsent, syncAnalytics } from '@/lib/analytics'
import { hasPendingCheckout, reportConfirmedCheckout, type ConfirmedCheckout } from '@/lib/analytics-checkout'

const CHECKOUT_RETURN_PATHS = new Set(['/dashboard/my-orders', '/dashboard/my-orders/payment', '/dashboard/credits', '/dashboard/settings', '/open-shop/success'])

export function AnalyticsNavigation() {
  const pathname = usePathname()
  const search = useSearchParams()
  const sessionId = CHECKOUT_RETURN_PATHS.has(pathname) ? search.get('session_id') : null

  useEffect(() => { syncAnalytics() }, [pathname, search])
  useEffect(() => subscribeToAnalyticsConsent(() => { syncAnalytics() }), [])
  useEffect(() => {
    if (!sessionId || !hasPendingCheckout(sessionId)) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>

    function stop() {
      controller.abort()
      clearTimeout(timer)
    }

    async function verify(id: string, attempt: number) {
      if (controller.signal.aborted || !hasPendingCheckout(id)) return
      try {
        const response = await fetch('/api/analytics/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: id }),
          signal: controller.signal,
        })
        if (response.status === 200) {
          const conversion: ConfirmedCheckout = await response.json()
          if (!controller.signal.aborted) await reportConfirmedCheckout(id, conversion)
          return
        }
        if (response.status !== 202 && response.status < 500) return
      } catch {
        // A transient error shouldn't interrupt the checkout return page.
      }
      if (!controller.signal.aborted && attempt < 20) {
        timer = setTimeout(() => { void verify(id, attempt + 1) }, 1500)
      }
    }

    const unsubscribe = subscribeToAnalyticsConsent(() => { if (!hasPendingCheckout(sessionId)) stop() })
    void verify(sessionId, 1)
    return () => { unsubscribe(); stop() }
  }, [sessionId])

  return null
}
